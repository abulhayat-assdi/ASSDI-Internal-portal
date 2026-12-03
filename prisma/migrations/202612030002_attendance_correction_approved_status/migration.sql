-- The reviewer now chooses what an approved correction sets the day to
-- (default Late), which may differ from what the student asked for. Additive
-- only: older approved rows keep NULL, meaning "set to the requested status".
ALTER TABLE "attendance_correction_requests" ADD COLUMN IF NOT EXISTS "approved_status" "AttendanceStatus";
