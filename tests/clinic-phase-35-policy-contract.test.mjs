import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A policy-contract test, NOT proof that existing API endpoints enforce it.
// Later phases must add real negative HTTP, database and native-client tests.
const policy = JSON.parse(readFileSync(new URL(
  "../docs/CLINIC-PHASE-35-ROLE-CONTRACT.json", import.meta.url
), "utf8"));

test("PH35 target defines exactly six roles and three web apps", () => {
  assert.equal(policy.status, "TARGET_ONLY_NOT_RUNTIME_ENFORCED");
  assert.deepEqual(policy.roles.map(role => role.id), [
    "platform_admin", "clinic_owner", "dentist",
    "receptionist", "dental_assistant", "patient"
  ]);
  assert.equal(new Set(policy.roles.map(role => role.id)).size, 6);
  assert.deepEqual(policy.webApps, ["admin-web", "clinic-web", "patient-web"]);
  assert.equal(policy.identity.registeredIsPrivilegedRole, false);
});

test("PH35 admin and receptionist are web-only; only approved roles access mobile", () => {
  const byRole = Object.fromEntries(policy.roles.map(role => [role.id, role]));
  assert.equal(byRole.platform_admin.web, "admin-web");
  assert.equal(byRole.platform_admin.mobile, null);
  assert.equal(byRole.receptionist.web, "clinic-web");
  assert.equal(byRole.receptionist.mobile, null);
  assert.deepEqual(policy.mobileExperiences.map(app => [app.id, app.roles]), [
    ["clinic-mobile", ["clinic_owner", "dentist", "dental_assistant"]],
    ["patient-mobile", ["patient"]]
  ]);
  for (const app of policy.mobileExperiences) {
    for (const role of app.roles) assert.equal(byRole[role]?.mobile, app.id);
  }
});

test("PH35 ownership approval precedes plan activation without payment", () => {
  const flow = policy.ownerApplication;
  assert.deepEqual(flow.allowedAdminDecisions, ["approve", "reject", "needs_info"]);
  assert.equal(flow.states.includes("approved_pending_plan"), true);
  assert.equal(flow.planSelectionRequiresApproval, true);
  assert.equal(flow.paymentRequired, false);
  assert.equal(flow.refundWorkflowRequired, false);
  assert.equal(flow.roleGrantOnlyOnPlanActivation, true);
  assert.equal(flow.rejectedNeverGrantsOwner, true);
  assert.equal(flow.adminDecisionRequiresMfa, true);
  assert.equal(flow.clinicCanOperateWithoutActiveApproval, false);
});

test("PH35 staff accounts are owner provisioned with single-use credential rotation", () => {
  const staff = policy.staffProvisioning;
  assert.equal(staff.creatorRole, "clinic_owner");
  assert.deepEqual(staff.assignableRoles, [
    "dentist", "receptionist", "dental_assistant"
  ]);
  for (const key of [
    "temporaryUsernameAndPassword", "credentialsExpire", "singleUseActivation",
    "firstLoginRequiresUsernameChange", "firstLoginRequiresPasswordChange",
    "firstLoginCannotAccessAppBeforeCompletion", "temporaryPasswordCannotBeReadAgain",
    "roleAndTenantFromServerOnly"
  ]) assert.equal(staff[key], true, key);
  assert.equal(staff.publicStaffSignupAllowed, false);
  assert.equal(staff.temporaryPasswordStoredInPlaintext, false);
});

test("PH35 patients, owners, and receptionists cannot inherit clinical powers", () => {
  const a = policy.authorization;
  for (const key of [
    "trustClientRole", "trustClientClinicIdWithoutMembership",
    "patientCanGrantClinicalAccess", "clinicOwnerAutomaticallyClinician",
    "receptionistCanReadClinicalCharts", "platformAdminRoutineClinicalAccess"
  ]) assert.equal(a[key], false, key);
  for (const key of [
    "verifyActiveMembershipEveryProtectedRequest",
    "verifyResourceClinicAndPatientScope",
    "dentistClinicalAccessRequiresVerifiedCredentials",
    "assistantLimitedToAssignedTasks", "multiClinicSwitchReauthorizes",
    "revokedRoleMustInvalidateSessions"
  ]) assert.equal(a[key], true, key);
});

test("PH35 migration cannot silently escalate old roles or delete historical data", () => {
  const m = policy.safeMigration;
  assert.deepEqual(m.deprecatedRoles, [
    "manager", "cashier", "platform_support_agent"
  ]);
  assert.equal(m.autoPromoteLegacyManagerToOwner, false);
  assert.equal(m.autoMergeLegacyCashierWithoutReview, false);
  for (const key of [
    "preserveAccounts", "preserveClinicRecords",
    "preserveLegacyInvoices", "noDestructiveProductionChangesInPhase35"
  ]) assert.equal(m[key], true, key);
});
