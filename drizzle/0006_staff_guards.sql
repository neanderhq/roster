-- Staff integrity rules that must hold no matter which code path writes the data.
-- Custom SQLSTATEs (class RS) let the application map each rule to a message.
--   RS001 MANAGER_LOOP, RS002 MANAGER_ROLE, RS003 LAST_HR_ADMIN, RS004 HAS_REPORTS,
--   RS005 FALLBACK_APPROVER

-- A manager must be a manager or HR admin, and the reporting line must not loop.
CREATE FUNCTION staff_manager_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  manager_role text;
BEGIN
  IF NEW.manager_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT role INTO manager_role FROM "user" WHERE id = NEW.manager_id;
  IF manager_role IS NULL OR manager_role NOT IN ('manager', 'hr_admin') THEN
    RAISE EXCEPTION 'MANAGER_ROLE' USING ERRCODE = 'RS002';
  END IF;
  IF EXISTS (
    WITH RECURSIVE chain(user_id, manager_id) AS (
      SELECT s.user_id, s.manager_id FROM staff s WHERE s.user_id = NEW.manager_id
      UNION
      SELECT s.user_id, s.manager_id FROM staff s JOIN chain c ON s.user_id = c.manager_id
    )
    SELECT 1 FROM chain WHERE user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'MANAGER_LOOP' USING ERRCODE = 'RS001';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER staff_manager_guard
  BEFORE INSERT OR UPDATE OF manager_id ON staff
  FOR EACH ROW EXECUTE FUNCTION staff_manager_guard();--> statement-breakpoint

-- There is always at least one active HR admin. An advisory lock serialises concurrent
-- demotions, so two admins demoting each other cannot both pass.
CREATE FUNCTION hr_admin_floor_on_user() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.role = 'hr_admin' AND NEW.role <> 'hr_admin'
     AND EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.id AND status = 'active') THEN
    PERFORM pg_advisory_xact_lock(727002);
    IF NOT EXISTS (
      SELECT 1 FROM "user" u JOIN staff s ON s.user_id = u.id
      WHERE u.role = 'hr_admin' AND s.status = 'active' AND u.id <> OLD.id
    ) THEN
      RAISE EXCEPTION 'LAST_HR_ADMIN' USING ERRCODE = 'RS003';
    END IF;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER hr_admin_floor
  BEFORE UPDATE OF role ON "user"
  FOR EACH ROW EXECUTE FUNCTION hr_admin_floor_on_user();--> statement-breakpoint

CREATE FUNCTION hr_admin_floor_on_staff() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'active' AND NEW.status <> 'active'
     AND EXISTS (SELECT 1 FROM "user" WHERE id = OLD.user_id AND role = 'hr_admin') THEN
    PERFORM pg_advisory_xact_lock(727002);
    IF NOT EXISTS (
      SELECT 1 FROM "user" u JOIN staff s ON s.user_id = u.id
      WHERE u.role = 'hr_admin' AND s.status = 'active' AND u.id <> OLD.user_id
    ) THEN
      RAISE EXCEPTION 'LAST_HR_ADMIN' USING ERRCODE = 'RS003';
    END IF;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER hr_admin_floor
  BEFORE UPDATE OF status ON staff
  FOR EACH ROW EXECUTE FUNCTION hr_admin_floor_on_staff();--> statement-breakpoint

-- Demoting someone to employee while people still report to them would leave those
-- people with a manager who cannot manage.
CREATE FUNCTION role_with_reports() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.role = 'employee' AND OLD.role <> 'employee'
     AND EXISTS (SELECT 1 FROM staff WHERE manager_id = OLD.id AND status <> 'deactivated') THEN
    RAISE EXCEPTION 'HAS_REPORTS' USING ERRCODE = 'RS004';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER role_with_reports
  BEFORE UPDATE OF role ON "user"
  FOR EACH ROW EXECUTE FUNCTION role_with_reports();--> statement-breakpoint

-- The fallback approver must be an active HR admin.
CREATE FUNCTION fallback_approver_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.fallback_approver_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "user" u JOIN staff s ON s.user_id = u.id
    WHERE u.id = NEW.fallback_approver_id AND u.role = 'hr_admin' AND s.status = 'active'
  ) THEN
    RAISE EXCEPTION 'FALLBACK_APPROVER' USING ERRCODE = 'RS005';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER fallback_approver_guard
  BEFORE INSERT OR UPDATE OF fallback_approver_id ON company_settings
  FOR EACH ROW EXECUTE FUNCTION fallback_approver_guard();
