import {platformGrants} from "./role-policy.js";
import {staffActivationRouter} from "./staff-activation.js";
import {routeWorkspace,workspaceAllowed,identityRequestAllowed} from "./platform-access.js";
import {permitsLegacyClinicFixtures} from "./legacy-clinic-fixture-policy.js";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { db, sqlClient, schema } from "@dandanlink/db";
import { hasAdminAccess, normalizePreference } from "@dandanlink/domain";
import { auth } from "./auth.js";
import { devEmailVerificationDisabled, permitsUnverifiedEmail } from "./email-policy.js";
import { phase02Router } from "./phase02.js";
import { ownerApplicationRouter } from "./owner-application-router.js";
import { adminOwnerApplicationRouter } from "./admin-owner-application-router.js";
import { phase03Router } from "./phase03.js";
import { patientRegistryRouter } from "./patient-registry.js";
import { operationsRouter } from "./operations-router.js";
import { appointmentsRouter } from "./appointments-router.js";
import { clinicalRouter } from "./clinical-router.js";
import { chartRouter } from "./chart-router.js";
import { treatmentRouter } from "./treatment-router.js";
import { billingRouter } from "./billing-router.js";
import { expenseRouter } from "./expense-router.js";
import { listingRouter } from "./listing-router.js";
import { discoveryRouter } from "./discovery-router.js";
import { patientAccountRouter } from "./patient-account-router.js";
import { patientBookingRouter } from "./patient-booking-router.js";
import { patientFavoritesRouter } from "./patient-favorites-router.js";
import { patientReviewRouter } from "./patient-review-router.js";
import { insightsRouter } from "./insights-router.js";
import { supportRouter } from "./support-router.js";
import { adminFinanceRouter } from "./admin-finance-router.js";
import { adminSecurityRouter } from "./admin-security-router.js";
import { adminCenterRouter } from "./admin-center-router.js";
import { portabilityRouter } from "./portability-router.js";
import { pilotFeedbackRouter } from "./pilot-feedback-router.js";
import { protectHealthWrites, getPilotReadiness } from "./pilot-gate.js";
import { startBookingNotificationWorker } from "./booking-notifications.js";
import { assertProductionConfiguration } from "./production-config.js";
import { operationalAlerts } from "./phase30-observability.js";
import { startBackupWatchdog } from "./phase30-backup-watchdog.js";
import { startOperationalAlertDelivery } from "./phase31-alert-runtime.js";
import { BoundedReadinessProbe } from "./phase33-readiness.js";
import { BoundedShutdown } from "./phase33-shutdown.js";

// Stop production startup before any HTTP listener or booking worker exists.
assertProductionConfiguration();
console.info("[startup] configuration accepted; registering HTTP routes");

const app = express();
let draining=false;
app.disable("x-powered-by");
app.use(helmet());
const trusted = [
  process.env.CLINIC_WEB_URL || "http://localhost:3001",
  process.env.ADMIN_WEB_URL || "http://localhost:3000",
  process.env.PATIENT_WEB_URL || "http://localhost:3002"
];
app.use(cors({ origin: trusted, credentials: true }));
app.use((req,res,next)=>{
  if(!draining){next();return;}
  // Requests arriving during teardown must never create uncertain new
  // bookings, appointments, clinical records or MFA changes.
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Retry-After","5");
  res.status(503).json({code:"SERVICE_SHUTTING_DOWN",
    messageKey:"errors.unavailable"});
});
app.use((req, res, next) => {
  res.locals.requestId = randomUUID();
  res.setHeader("X-Request-ID", res.locals.requestId);
  // A single finish hook covers Better Auth, every nested router and 5xx handlers.
  // The alert model only receives the controlled route GROUP and status; no query,
  // URL parameters, body, identity, headers, IP or medical information is logged.
  res.once("finish",()=>operationalAlerts.recordHttp(req.path,res.statusCode));
  // Sensitive identities, role grants, bookings and patient/clinical records
  // must not be cached in shared proxies or a prior user's browser session.
  const privatePath=req.path.toLowerCase();
  // Fixed route-family diagnostics only; never record application IDs, identity,
  // credentials, document contents, raw URLs or query strings.
  if(/^\/v1\/owner-applications(?:\/|$)/.test(privatePath)){
   const started=Date.now();
   res.once("finish",()=>{
    const method=["GET","POST","PUT","DELETE","HEAD","OPTIONS"].includes(req.method)?req.method:"OTHER";
    const code=typeof res.locals.ownerApplicationCode==="string"&&/^[A-Z0-9_]{1,64}$/.test(res.locals.ownerApplicationCode)?res.locals.ownerApplicationCode:"NONE";
    console.info("[owner-application] "+JSON.stringify({method,status:res.statusCode,code,durationMs:Date.now()-started}));
   });
  }
  if(privatePath.startsWith("/v1/")||privatePath.startsWith("/api/auth/")){
    res.setHeader("Cache-Control","private, no-store, max-age=0");
    res.setHeader("Pragma","no-cache");
  }
  next();
});
// Apply role/transport policy before exposing a session through Better Auth.
app.use("/api/auth",async(req,res,next)=>{
 try{
  if(!permitsLegacyClinicFixtures()&&["/get-session","/list-sessions","/change-password","/change-email","/update-user","/two-factor/enable","/two-factor/disable"].includes(req.path.toLowerCase())){
   const h=fromNodeHeaders(req.headers),s=await auth.api.getSession({headers:h});
   if(s?.user&&!await identityRequestAllowed(s.user.id,h,"shared")){res.status(403).json({code:"WORKSPACE_DENIED"});return}
  }
  next();
 }catch(e){next(e)}
});
// Better Auth needs the original raw request, before the JSON parser.
app.all("/api/auth/*", toNodeHandler(auth));
// A browser must not perform cookie-authenticated state changes from an
// untrusted Origin. Native bearer clients and non-browser tools omit Origin.
app.use("/v1",(req,res,next)=>{
  const origin=req.headers.origin;
  if(!["GET","HEAD","OPTIONS"].includes(req.method)&&
     ((origin!==undefined&&!trusted.includes(origin))||
      req.headers["sec-fetch-site"]==="cross-site")){
    res.status(403).json({code:"ORIGIN_DENIED",messageKey:"errors.denied"});return;
  }
  next();
});
// Android's networking cookie jar can send the Better Auth login cookie
// alongside its signed Authorization bearer. Native ownership requests must
// authenticate exclusively via the bearer, never fall back to that cookie.
// Run before the central identity gate so both layers see the same identity.
// Browser requests (even with a spoofed client header) keep all origin checks.
app.use("/v1/owner-applications",(req,res,next)=>{
 if(req.headers.origin!==undefined||req.headers["x-dandanlink-client"]!=="clinic-mobile"){next();return;}
 if(!/^Bearer\s+\S+$/i.test(req.headers.authorization||"")){
  res.locals.ownerApplicationCode="NATIVE_BEARER_REQUIRED";
  res.status(401).json({code:"AUTH_REQUIRED"});return;
 }
 delete req.headers.cookie;
 next();
});
// Central surface gate covers every private router, including older admin endpoints.
app.use("/v1",async(req,res,next)=>{
 try{
  if(permitsLegacyClinicFixtures()){next();return}
  const workspace=routeWorkspace(req.path);
  if(!workspace){next();return}
  const h=fromNodeHeaders(req.headers);
  if(!workspaceAllowed(workspace,h)){res.status(403).json({code:"WORKSPACE_DENIED"});return}
  if(req.path==="/staff-activation"){next();return}
  if(h.has("cookie")||h.has("authorization")){
   const session=await auth.api.getSession({headers:h});
   if(session?.user&&!await identityRequestAllowed(session.user.id,h,workspace)){res.status(403).json({code:"WORKSPACE_DENIED"});return}
  }
  next();
 }catch(e){next(e)}
});
// Deny new protected health data writes until evidence-backed pilot approval in production.
app.use(protectHealthWrites);
// Only guarded registry imports accept CSV-sized JSON bodies.
// All other endpoints keep the 16 KiB body limit.
app.use("/v1/registry", express.json({limit:"1.5mb"}), patientRegistryRouter());
// PH11 receipt uploads accept bounded base64 PDF/image evidence only on the private expense router.
app.use("/v1/expenses", express.json({limit:"1.6mb"}), expenseRouter());
// PH12 private credential/photo evidence is bounded independently of routine 16 KB API requests.
app.use("/v1/listings",express.json({limit:"2.4mb"}),listingRouter());
app.use("/v1/owner-applications", express.json({limit:"2.8mb"}), ownerApplicationRouter());
app.use(express.json({ limit: "16kb" }));
app.use("/v1/staff-activation",staffActivationRouter());
app.use("/v1/discovery", discoveryRouter());
app.use("/v1/patients", patientAccountRouter());
app.use("/v1/booking", patientBookingRouter());
app.use("/v1/patient-favorites", patientFavoritesRouter());
app.use("/v1/reviews", patientReviewRouter());
app.use("/v1/insights", insightsRouter());
app.use("/v1/support", supportRouter());
app.use("/v1/admin/finance", adminFinanceRouter());
app.use("/v1/admin/owner-applications", adminOwnerApplicationRouter());
app.use("/v1/admin/security", adminSecurityRouter());
app.use("/v1/admin/center", adminCenterRouter());
app.use("/v1/portability", portabilityRouter());
app.use("/v1/pilot-feedback", pilotFeedbackRouter());
app.use("/v1/operations", operationsRouter());
app.use("/v1/appointments", appointmentsRouter());
// PH07 private clinical files have their own strictly bounded body parser.
app.use("/v1/clinical", express.json({limit:"3.5mb"}), clinicalRouter());
app.use("/v1/chart", chartRouter());
app.use("/v1/treatments", treatmentRouter());
app.use("/v1/billing", billingRouter());
const readiness=new BoundedReadinessProbe(
 ()=>sqlClient.unsafe("SELECT 1")
);
app.get("/health", (_req, res) =>{
 res.setHeader("Cache-Control","no-store");
 res.json({ status: "up" });
});
app.get("/ready", async (_req, res) => {
 res.setHeader("Cache-Control","no-store");
 // A timed-out check or a stuck SQL client is never a success response.
 if(await readiness.check()){res.json({status:"ready"});return;}
 res.status(503).json({code:"DB_UNAVAILABLE",messageKey:"errors.unavailable"});
});
app.get("/v1/public/status", (_req, res) => res.json({
  product: "DandanLink", release: "PH19", marketplaceAvailable: true, patientAccountsEnabled: true,
  patientWebBookingEnabled: true, nativeBookingEnabled: true,
  emailVerificationRequired: !devEmailVerificationDisabled,
  pilotReleaseEnabled: getPilotReadiness().releaseEnabled
}));

type Identity = { id: string; name: string; email: string; emailVerified: boolean; twoFactorEnabled?: boolean };
type Context = { identity: Identity; isPlatformAdmin: boolean; adminMfaVerified: boolean; platformRestricted:boolean };
type AuthenticatedRequest = Request & { identityContext?: Context };

async function loadIdentity(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const current = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!current?.user || !permitsUnverifiedEmail(current.user.emailVerified)) {
      res.status(401).json({ code: "AUTH_REQUIRED", messageKey: "errors.loginRequired" });
      return;
    }
    const membership = await db.query.platformAdmin.findFirst({
      where: eq(schema.platformAdmin.userId, current.user.id)
    });
    const factor = membership
      ? await db.query.twoFactor.findFirst({ where: eq(schema.twoFactor.userId, current.user.id) })
      : null;
    const mfa = hasAdminAccess(membership, true, Boolean(current.user.twoFactorEnabled && factor?.verified));
    const grants=await platformGrants(current.user.id);
    req.identityContext = {
      platformRestricted:grants.admin||grants.support,
      identity: {
        id: current.user.id, name: current.user.name, email: current.user.email,
        emailVerified: current.user.emailVerified, twoFactorEnabled: Boolean(current.user.twoFactorEnabled)
      },
      isPlatformAdmin: Boolean(membership && !membership.revokedAt),
      adminMfaVerified: mfa
    };
    next();
  } catch (error) {
    next(error);
  }
}

app.get("/v1/me", loadIdentity, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await db.query.user.findFirst({
      columns: { locale: true, calendar: true },
      where: eq(schema.user.id, req.identityContext!.identity.id)
    });
    res.json({
      user: req.identityContext!.identity,
      locale: user?.locale || "fa-AF", calendar: user?.calendar || "solar_hijri",
      isPlatformAdmin: req.identityContext!.isPlatformAdmin,
      adminMfaVerified: req.identityContext!.adminMfaVerified
    });
  } catch (error) { next(error); }
});

app.put("/v1/me/preferences", loadIdentity, async (req: AuthenticatedRequest, res, next) => {
  try {
    const validated = normalizePreference(req.body?.locale, req.body?.calendar);
    if (!validated.ok) {
      res.status(422).json({ code: "INVALID_PREFERENCE", messageKey: "errors.invalidPreference" });
      return;
    }
    await db.update(schema.user).set({
      locale: validated.locale, calendar: validated.calendar, updatedAt: new Date()
    }).where(eq(schema.user.id, req.identityContext!.identity.id));
    res.json({ locale: validated.locale, calendar: validated.calendar });
  } catch (error) { next(error); }
});

app.get("/v1/clinic/home", loadIdentity, (req: AuthenticatedRequest, res) => {
  if (req.identityContext!.platformRestricted) {
    res.status(403).json({ code: "WRONG_WORKSPACE", messageKey: "errors.denied" });
    return;
  }
  res.json({
    greetingName: req.identityContext!.identity.name,
    phase: "clinic_onboarding", nextAction: "create_or_review_clinic",
    enabledModules: ["account", "preferences", "clinic_onboarding", "subscription"]
  });
});

app.get("/v1/admin/home", loadIdentity, async (req: AuthenticatedRequest, res, next) => {
  const ctx = req.identityContext!;
  if (!ctx.isPlatformAdmin || !ctx.adminMfaVerified) {
    res.status(403).json({
      code: ctx.isPlatformAdmin ? "MFA_REQUIRED" : "ADMIN_DENIED",
      messageKey: ctx.isPlatformAdmin ? "errors.mfaRequired" : "errors.denied"
    });
    return;
  }
  try {
    await db.insert(schema.auditEvent).values({
      id: randomUUID(), actorId: ctx.identity.id, action: "admin.home.view",
      subjectType: "platform", outcome: "success"
    });
    res.json({ name: ctx.identity.name, release: "PH02", modules: ["account", "security", "verification", "plans", "subscriptions"] });
  } catch (error) { next(error); }
});
app.use("/v1/team", phase03Router());
app.use("/v1", phase02Router());
app.use("/v1", (_req, res) => res.status(404).json({ code: "NOT_FOUND", messageKey: "errors.notFound" }));
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  // Express body-parser faults are input errors, not internal server errors.
  // Do not reflect a malformed payload, parsing exception or patient details.
  const type=error&&typeof error==="object"&&"type" in error?
    String((error as {type:unknown}).type):"";
  if(type==="entity.too.large"){
    res.status(413).json({code:"BODY_TOO_LARGE",messageKey:"errors.invalidInput",
      requestId:res.locals.requestId});return;
  }
  if(type==="entity.parse.failed"||type==="charset.unsupported"||type==="encoding.unsupported"){
    res.status(type==="entity.parse.failed"?400:415).json({
      code:type==="entity.parse.failed"?"INVALID_JSON":"UNSUPPORTED_REQUEST_ENCODING",
      messageKey:"errors.invalidInput",requestId:res.locals.requestId});return;
  }
  // Never return stack traces, tokens, medical information, or user identifiers.
  console.error("API error", error instanceof Error ? error.name : "unknown");
  res.status(500).json({ code: "INTERNAL_ERROR", messageKey: "errors.unavailable", requestId: res.locals.requestId });
});

const port = Number(process.env.PORT || "4000");
console.info("[startup] opening HTTP listener");
const server = app.listen(port, "0.0.0.0", () => {
  console.info("DandanLink API listening on port " + port);
});
// Start the alert queue before workers can report notification/backup failures.
const stopOperationalAlerts = startOperationalAlertDelivery();
const stopBookingNotifications = startBookingNotificationWorker();
const stopBackupWatchdog = startBackupWatchdog();
// Limit slow header floods and connection monopolization, while allowing
// bounded private uploads and verified mobile traffic on slower networks.
server.headersTimeout=20_000;
server.requestTimeout=120_000;
server.keepAliveTimeout=5_000;
server.maxRequestsPerSocket=100;
server.maxHeadersCount=64;

const shutdown=new BoundedShutdown({
 stopNewWork:()=>{
  draining=true;
  stopBackupWatchdog();stopOperationalAlerts();
 },
 stopWorker:stopBookingNotifications,
 closeHttp:()=>new Promise<void>((resolve,reject)=>{
  server.close(error=>error?reject(error):resolve());
  // Keepalive connections should not block draining active API writes.
  server.closeIdleConnections();
 }),
 forceHttp:()=>server.closeAllConnections(),
 closeDb:()=>sqlClient.end()
});
const onShutdown=()=>{
 void shutdown.run().then(outcome=>{
  if(outcome!=="clean")console.error("[phase33-shutdown] "+outcome.toUpperCase());
  process.exit(outcome==="clean"?0:1);
 }).catch(()=>{
  console.error("[phase33-shutdown] FAILED");
  process.exit(1);
 });
};
process.on("SIGINT",onShutdown);
process.on("SIGTERM",onShutdown);
