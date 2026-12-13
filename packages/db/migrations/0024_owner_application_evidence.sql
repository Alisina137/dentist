-- Phase 37: bounded private evidence, and a single unresolved application per identity.
CREATE UNIQUE INDEX clinic_owner_open_application_idx ON clinic_owner_applications(applicant_user_id)
 WHERE state IN ('draft','submitted','needs_info','approved_pending_plan');
CREATE TABLE clinic_owner_evidence_payloads (
 evidence_id text PRIMARY KEY REFERENCES clinic_owner_application_evidence(id),
 content_base64 text NOT NULL CHECK(length(content_base64) BETWEEN 12 AND 2796204)
);
