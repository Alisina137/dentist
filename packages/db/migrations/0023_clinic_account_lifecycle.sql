-- Phase 36: additive lifecycle foundation. Legacy routes and grants remain unchanged.
CREATE TABLE clinic_owner_applications (
 id text PRIMARY KEY,
 applicant_user_id text NOT NULL REFERENCES auth_users(id),
 state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','submitted','needs_info','rejected','approved_pending_plan','activated')),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 clinic_details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(clinic_details)='object'),
 attested_at timestamptz,
 submitted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,applicant_user_id),
 CHECK(state='draft' OR (attested_at IS NOT NULL AND submitted_at IS NOT NULL))
);
CREATE INDEX owner_application_user_state_idx ON clinic_owner_applications(applicant_user_id,state);
CREATE INDEX owner_application_review_queue_idx ON clinic_owner_applications(state,submitted_at);
CREATE TABLE clinic_owner_application_evidence (
 id text PRIMARY KEY,
 application_id text NOT NULL,
 applicant_user_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('clinic_license','professional_credential','other')),
 file_name text NOT NULL,
 mime text NOT NULL CHECK(mime IN ('application/pdf','image/png','image/jpeg')),
 size_bytes integer NOT NULL CHECK(size_bytes BETWEEN 1 AND 2097152),
 digest text NOT NULL,
 storage_reference text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(application_id,applicant_user_id) REFERENCES clinic_owner_applications(id,applicant_user_id)
);
CREATE INDEX owner_application_evidence_idx ON clinic_owner_application_evidence(application_id);
CREATE TABLE clinic_owner_application_reviews (
 id text PRIMARY KEY,
 application_id text NOT NULL REFERENCES clinic_owner_applications(id),
 application_revision integer NOT NULL CHECK(application_revision>0),
 reviewer_user_id text NOT NULL REFERENCES platform_admins(user_id),
 decision text NOT NULL CHECK(decision IN ('approve','reject','needs_info')),
 reason text NOT NULL CHECK(length(trim(reason))>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(application_id,application_revision)
);
CREATE INDEX owner_application_reviews_idx ON clinic_owner_application_reviews(application_id,created_at);
-- Composite tenant/identity keys are additive; existing primary keys and roles are preserved.
CREATE UNIQUE INDEX clinic_membership_identity_scope_idx ON clinic_memberships(id,clinic_id,user_id);
CREATE UNIQUE INDEX clinic_subscription_scope_idx ON clinic_subscriptions(id,clinic_id);
CREATE TABLE clinic_owner_activations (
 application_id text PRIMARY KEY,
 applicant_user_id text NOT NULL,
 clinic_id text NOT NULL UNIQUE REFERENCES clinics(id),
 membership_id text NOT NULL UNIQUE,
 subscription_id text NOT NULL UNIQUE,
 initial_plan_version_id text NOT NULL REFERENCES platform_plan_versions(id),
 idempotency_key text NOT NULL UNIQUE CHECK(length(trim(idempotency_key))>0),
 activated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(application_id,applicant_user_id) REFERENCES clinic_owner_applications(id,applicant_user_id),
 FOREIGN KEY(membership_id,clinic_id,applicant_user_id) REFERENCES clinic_memberships(id,clinic_id,user_id),
 FOREIGN KEY(subscription_id,clinic_id) REFERENCES clinic_subscriptions(id,clinic_id)
);
CREATE TABLE clinic_staff_credentials (
 id text PRIMARY KEY,
 clinic_id text NOT NULL REFERENCES clinics(id),
 user_id text NOT NULL REFERENCES auth_users(id),
 membership_id text NOT NULL,
 issued_by_user_id text NOT NULL REFERENCES auth_users(id),
 temporary_username text NOT NULL CHECK(length(trim(temporary_username))>0),
 temporary_password_hash text NOT NULL CHECK(length(temporary_password_hash)>0),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','consumed','revoked','expired')),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 revoked_at timestamptz,
 FOREIGN KEY(membership_id,clinic_id,user_id) REFERENCES clinic_memberships(id,clinic_id,user_id),
 CHECK(expires_at>created_at),
 CHECK((state='consumed')=(consumed_at IS NOT NULL)),
 CHECK((state='revoked')=(revoked_at IS NOT NULL)),
 CHECK(consumed_at IS NULL OR (consumed_at>=created_at AND consumed_at<expires_at))
);
CREATE UNIQUE INDEX staff_credentials_pending_membership_idx ON clinic_staff_credentials(membership_id) WHERE state='pending';
CREATE UNIQUE INDEX staff_credentials_pending_username_idx ON clinic_staff_credentials(lower(trim(temporary_username))) WHERE state='pending';
CREATE INDEX staff_credentials_clinic_state_idx ON clinic_staff_credentials(clinic_id,state);
-- Legacy roles are recorded for human reconciliation, never upgraded automatically.
CREATE TABLE clinic_legacy_role_reconciliation (
 membership_id text PRIMARY KEY REFERENCES clinic_memberships(id),
 original_role text NOT NULL CHECK(original_role IN ('manager','cashier')),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','resolved')),
 reviewed_by text REFERENCES auth_users(id),
 reviewed_at timestamptz,
 resolution text,
 CHECK((state='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND resolution IS NULL)
    OR (state='resolved' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND resolution IS NOT NULL))
);
INSERT INTO clinic_legacy_role_reconciliation(membership_id,original_role)
 SELECT id,role FROM clinic_memberships WHERE role IN ('manager','cashier');
-- Decision history and application transition rules for the NEW lifecycle only.
CREATE FUNCTION phase36_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Owner application reviews are immutable'; END IF;
 IF NOT EXISTS (SELECT 1 FROM platform_admins WHERE user_id=NEW.reviewer_user_id AND revoked_at IS NULL)
 THEN RAISE EXCEPTION 'Active platform administrator required'; END IF;
 IF NOT EXISTS (SELECT 1 FROM clinic_owner_applications
   WHERE id=NEW.application_id AND state='submitted' AND revision=NEW.application_revision
   AND applicant_user_id<>NEW.reviewer_user_id FOR UPDATE)
 THEN RAISE EXCEPTION 'Review requires current submitted application and independent reviewer'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER phase36_review_guard BEFORE INSERT OR UPDATE OR DELETE ON clinic_owner_application_reviews
 FOR EACH ROW EXECUTE FUNCTION phase36_review_guard();
CREATE FUNCTION phase36_application_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected_decision text;
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.state<>'draft' OR NEW.revision<>1 THEN RAISE EXCEPTION 'Application must start in draft'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.id<>OLD.id OR NEW.applicant_user_id<>OLD.applicant_user_id OR NEW.created_at<>OLD.created_at
   OR NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Immutable identity or stale application revision'; END IF;
 IF NEW.state=OLD.state AND OLD.state IN ('draft','needs_info') THEN RETURN NEW; END IF;
 IF OLD.state IN ('draft','needs_info') AND NEW.state='submitted' THEN
   IF NOT EXISTS(SELECT 1 FROM auth_users WHERE id=NEW.applicant_user_id AND email_verified)
   THEN RAISE EXCEPTION 'Verified applicant required'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.clinic_details IS DISTINCT FROM OLD.clinic_details OR NEW.attested_at IS DISTINCT FROM OLD.attested_at
   OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN RAISE EXCEPTION 'Submitted details cannot be changed'; END IF;
 IF OLD.state='submitted' AND NEW.state IN ('needs_info','rejected','approved_pending_plan') THEN
   expected_decision := CASE NEW.state WHEN 'approved_pending_plan' THEN 'approve' WHEN 'rejected' THEN 'reject' ELSE 'needs_info' END;
   IF NOT EXISTS (SELECT 1 FROM clinic_owner_application_reviews WHERE application_id=OLD.id AND application_revision=OLD.revision AND decision=expected_decision)
   THEN RAISE EXCEPTION 'Matching admin review required'; END IF;
   RETURN NEW;
 END IF;
 IF OLD.state='approved_pending_plan' AND NEW.state='activated' AND EXISTS
   (SELECT 1 FROM clinic_owner_activations WHERE application_id=OLD.id)
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Illegal owner application transition';
END $$;
CREATE TRIGGER phase36_application_guard BEFORE INSERT OR UPDATE ON clinic_owner_applications
 FOR EACH ROW EXECUTE FUNCTION phase36_application_guard();
CREATE FUNCTION phase36_activation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Activation records are immutable'; END IF;
 IF NOT EXISTS(SELECT 1 FROM clinic_owner_applications WHERE id=NEW.application_id
   AND applicant_user_id=NEW.applicant_user_id AND state='approved_pending_plan' FOR UPDATE)
 THEN RAISE EXCEPTION 'Approved application required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM clinics c JOIN clinic_memberships m ON m.clinic_id=c.id
   JOIN clinic_subscriptions s ON s.clinic_id=c.id JOIN platform_plan_versions p ON p.id=s.plan_version_id
   WHERE c.id=NEW.clinic_id AND c.owner_user_id=NEW.applicant_user_id AND c.status='approved'
   AND m.id=NEW.membership_id AND m.user_id=NEW.applicant_user_id AND m.role='owner' AND m.status='active'
   AND s.id=NEW.subscription_id AND s.status='active' AND s.plan_version_id=NEW.initial_plan_version_id AND p.active
   AND p.effective_at<=now() AND s.current_period_ends_at>now())
 THEN RAISE EXCEPTION 'Matching active owner, clinic, plan and subscription required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER phase36_activation_guard BEFORE INSERT OR UPDATE OR DELETE ON clinic_owner_activations
 FOR EACH ROW EXECUTE FUNCTION phase36_activation_guard();
CREATE FUNCTION phase36_activation_complete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM clinic_owner_applications WHERE id=NEW.application_id AND state='activated')
 THEN RAISE EXCEPTION 'Activation and application transition must commit together'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER phase36_activation_complete AFTER INSERT ON clinic_owner_activations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION phase36_activation_complete();

CREATE FUNCTION phase36_staff_credential_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.state<>'pending' THEN RAISE EXCEPTION 'New credential must be pending'; END IF;
   IF NOT EXISTS(SELECT 1 FROM clinic_memberships WHERE id=NEW.membership_id AND clinic_id=NEW.clinic_id
      AND user_id=NEW.user_id AND role IN ('dentist','receptionist','assistant') AND status='suspended')
   THEN RAISE EXCEPTION 'Pending credential requires suspended scoped staff membership'; END IF;
   IF NOT EXISTS(SELECT 1 FROM clinic_memberships WHERE clinic_id=NEW.clinic_id AND user_id=NEW.issued_by_user_id
      AND role='owner' AND status='active')
   THEN RAISE EXCEPTION 'Active scoped owner required'; END IF;
   RETURN NEW;
 END IF;
 IF OLD.state<>'pending' OR NEW.state NOT IN ('consumed','revoked','expired')
    OR NEW.id<>OLD.id OR NEW.clinic_id<>OLD.clinic_id OR NEW.user_id<>OLD.user_id OR NEW.membership_id<>OLD.membership_id
    OR NEW.issued_by_user_id<>OLD.issued_by_user_id OR NEW.temporary_username<>OLD.temporary_username
    OR NEW.temporary_password_hash<>OLD.temporary_password_hash OR NEW.created_at<>OLD.created_at OR NEW.expires_at<>OLD.expires_at
 THEN RAISE EXCEPTION 'Credential identity is immutable and terminal state cannot be reused'; END IF;
 IF NEW.state='consumed' AND now()>=OLD.expires_at THEN RAISE EXCEPTION 'Credential expired'; END IF;
 IF NEW.state='expired' AND now()<OLD.expires_at THEN RAISE EXCEPTION 'Credential not expired'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER phase36_staff_credential_guard BEFORE INSERT OR UPDATE ON clinic_staff_credentials FOR EACH ROW EXECUTE FUNCTION phase36_staff_credential_guard();
