-- Explicit, scoped assistant appointment tasks; existing clinical records are unchanged.
CREATE UNIQUE INDEX phase45_appointment_scope_idx ON clinic_appointments(id,clinic_id);
CREATE UNIQUE INDEX phase45_membership_scope_idx ON clinic_memberships(id,clinic_id);
CREATE TABLE clinic_assistant_tasks (
 appointment_id text NOT NULL,
 clinic_id text NOT NULL REFERENCES clinics(id),
 assistant_membership_id text NOT NULL,
 assigned_by text NOT NULL REFERENCES auth_users(id),
 assigned_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz,
 revoked_by text REFERENCES auth_users(id),
 PRIMARY KEY(appointment_id,assistant_membership_id),
 FOREIGN KEY(appointment_id,clinic_id) REFERENCES clinic_appointments(id,clinic_id),
 FOREIGN KEY(assistant_membership_id,clinic_id) REFERENCES clinic_memberships(id,clinic_id),
 CHECK((revoked_at IS NULL)=(revoked_by IS NULL)),
 CHECK(revoked_at IS NULL OR revoked_at>=assigned_at)
);
CREATE INDEX phase45_assistant_tasks_scope_idx ON clinic_assistant_tasks(clinic_id,assistant_membership_id,appointment_id) WHERE revoked_at IS NULL;
