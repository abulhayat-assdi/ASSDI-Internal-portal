// ============================================================
// As-Sunnah Skill Development Institute — Permission System
// ============================================================

// The permanent platform owner: this account can't be stripped of admin from
// inside the app, and is re-promoted to super_admin on login from the admin
// host. Overridable per deployment; the literal is the existing production
// value, kept as the fallback so behaviour doesn't change on upgrade.
// NEXT_PUBLIC_ because the access-management screen renders it client-side.
export const PORTAL_OWNER_EMAIL =
    process.env.NEXT_PUBLIC_PORTAL_OWNER_EMAIL?.toLowerCase().trim() || "mohammadabulhayatt@gmail.com";

export type PermissionKey =
    | "competitions_view"
    | "business_incubation"
    | "admin_incubation"
    | "crm_supervisor"
    | "crm_admin"
    | "pronunciation_trainer"
    | "pronunciation_admin"
    | "schedule"
    | "routine"
    | "batch_info"
    | "resources"
    | "course_modules"
    | "policies"
    | "feedback"
    | "homework"
    | "quiz"
    | "teachers"
    | "attendance"
    | "teacher_attendance"
    | "admin_teacher_class_report"
    | "admin_attendance"
    | "admin_routine"
    | "reports"
    | "admin_panel"
    | "admin_homework"
    | "admin_quiz"
    | "admin_results"
    | "admin_leave"
    | "admin_library"
    | "library_central"
    | "admin_notices"
    | "admin_contact"
    | "admin_resources"
    | "admin_course_modules"
    | "admin_deployments"
    | "access_management"
    | "typing_game_teacher"
    | "typing_game_learn"
    | "admin_typing_game"
    | "typing_exam"
    | "admin_competitions"
    | "admin_cv"
    | "admin_batch_forms"
    | "admin_branding"
    | "admin_user_management"
    | "notice_board_manage";

export type PermissionGroup = "teacher" | "management" | "admin" | "system";

export interface PermissionMeta {
    label: string;
    path: string;
    group: PermissionGroup;
    icon: string;
    /** Match this exact path only, not its sub-paths. Needed for the Admin
     *  Panel landing page (/dashboard/admin), whose path is a prefix of every
     *  other admin page — each of those must carry its own permission. */
    exact?: boolean;
}

export const PERMISSION_META: Record<PermissionKey, PermissionMeta> = {
    competitions_view:{label:'Competitions workspace',path:'/dashboard/competitions',group:'teacher',icon:'🏆',exact:true},
    business_incubation: { label: "Business Incubation", path: "/dashboard/incubation", group: "teacher", icon: "🌱" },
    admin_incubation: { label: "Incubation Administration", path: "/dashboard/incubation/settings", group: "admin", icon: "🌱" },
    crm_supervisor: { label: "CRM Supervisor", path: "/dashboard/crm", group: "management", icon: "\uD83C\uDFA7" },
    crm_admin: { label: "CRM Administration", path: "/dashboard/crm/settings", group: "admin", icon: "\uD83C\uDFA7" },
    // Both open the separate Pronunciation app (new tab); the key decides the role there.
    pronunciation_trainer: { label: "Bangla Pronunciation (Trainer)", path: "/dashboard/pronunciation", group: "teacher", icon: "\uD83D\uDDE3\uFE0F" },
    pronunciation_admin: { label: "Bangla Pronunciation (Admin)", path: "/dashboard/pronunciation/admin", group: "admin", icon: "\uD83D\uDDE3\uFE0F" },
    schedule: { label: "Class Schedule", path: "/dashboard/schedule", group: "teacher", icon: "📅" },
    routine: { label: "Routine (view)", path: "/dashboard/manage-routine", group: "teacher", icon: "📆" },
    batch_info: { label: "All Batch Info", path: "/dashboard/all-batch-info", group: "teacher", icon: "📊" },
    resources: { label: "Resource Library", path: "/dashboard/resources", group: "teacher", icon: "🗂️" },
    course_modules: { label: "Course Modules", path: "/dashboard/course-modules", group: "teacher", icon: "📚" },
    policies: { label: "Policy & Minutes", path: "/dashboard/policies", group: "teacher", icon: "📋" },
    feedback: { label: "Feedback", path: "/dashboard/feedback", group: "teacher", icon: "💬" },
    homework: { label: "Homework", path: "/dashboard/homework", group: "teacher", icon: "📝" },
    quiz: { label: "Quiz", path: "/dashboard/quiz", group: "teacher", icon: "❓" },
    attendance: { label: "Attendance", path: "/dashboard/attendance", group: "teacher", icon: "🗓️" },
    teacher_attendance: { label: "Teacher Class Attendance", path: "/dashboard/teacher-attendance", group: "teacher", icon: "🧑‍🏫" },
    teachers: { label: "Teacher Directory", path: "/dashboard/teachers", group: "management", icon: "👥" },
    admin_panel: { label: "Admin Panel", path: "/dashboard/admin", group: "admin", icon: "⚙️", exact: true },
    admin_homework: { label: "Manage Homework", path: "/dashboard/admin/manage-homework", group: "admin", icon: "📁" },
    admin_quiz: { label: "Manage Quiz", path: "/dashboard/admin/manage-quiz", group: "admin", icon: "❓" },
    admin_results: { label: "Manage Results", path: "/dashboard/admin/manage-results", group: "admin", icon: "📝" },
    admin_leave: { label: "Student Leaves", path: "/dashboard/student-leaves", group: "admin", icon: "🏖️" },
    admin_library: { label: "Book Library", path: "/dashboard/admin/library", group: "admin", icon: "📚" },
    // Every course's books and borrowers, not just the holder's own course: see CROSS_COURSE_PERMISSIONS.
    library_central: { label: "Central Library (সব কোর্স)", path: "/dashboard/admin/library-central", group: "admin", icon: "🏛️" },
    admin_attendance: { label: "Attendance Report", path: "/dashboard/admin/attendance-report", group: "admin", icon: "📈" },
    admin_teacher_class_report: { label: "Teacher Class Report", path: "/dashboard/admin/teacher-class-report", group: "admin", icon: "🧑‍🏫" },
    admin_routine: { label: "Update Routine", path: "/dashboard/manage-routine", group: "admin", icon: "📆" },
    reports: { label: "Reports & Insights", path: "/dashboard/admin/reports", group: "admin", icon: "📊" },
    admin_notices: { label: "Student Notices", path: "/dashboard/admin/student-updates", group: "admin", icon: "🔔" },
    admin_contact: { label: "Contact Messages", path: "/dashboard/admin/contact-messages", group: "admin", icon: "📩" },
    admin_resources: { label: "Admin: Resources", path: "/dashboard/admin/resource-management", group: "admin", icon: "🗂️" },
    admin_course_modules: { label: "Manage Course Modules", path: "/dashboard/admin/course-modules", group: "admin", icon: "📚" },
    admin_deployments: { label: "Student Deployments", path: "/dashboard/admin/deployments", group: "admin", icon: "🚀" },
    access_management: { label: "Access Management", path: "/dashboard/admin/access-management", group: "system", icon: "🔑" },
    typing_game_teacher: { label: "Typing Adventure (Teacher)", path: "/dashboard/typing-game/teacher", group: "teacher", icon: "⌨️" },
    typing_game_learn: { label: "Typing Adventure (নিজের প্র্যাকটিস)", path: "/dashboard/typing-game/learn", group: "teacher", icon: "⌨️" },
    admin_typing_game: { label: "Typing Adventure (Admin)", path: "/dashboard/typing-game/admin", group: "admin", icon: "⌨️" },
    typing_exam: { label: "Typing Test Exam", path: "/dashboard/typing-exam", group: "teacher", icon: "📝" },
    admin_competitions: { label: "Competitions", path: "/dashboard/competitions", group: "admin", icon: "🏆" },
    admin_cv: { label: "CV Manager", path: "/dashboard/admin/cv-manager", group: "admin", icon: "📄" },
    admin_batch_forms: { label: "Batch Forms", path: "/dashboard/admin/batch-forms", group: "admin", icon: "🧾" },
    admin_branding: { label: "Branding & Settings", path: "/dashboard/settings/branding", group: "admin", icon: "🎨" },
    admin_user_management: { label: "User Management", path: "/dashboard/admin/user-management", group: "admin", icon: "🧑‍💼" },
    // Viewing /dashboard/notice-board is open to all staff (OPEN_DASHBOARD_PATHS);
    // this key gates every write and the /manage page (categories, templates).
    notice_board_manage: { label: "Notice Board (Edit)", path: "/dashboard/notice-board/manage", group: "admin", icon: "📋" },
};

// ------------------------------------------------------------
// Route → permission resolution (shared by every page guard)
// ------------------------------------------------------------
//
// DEFAULT-DENY: every page under /dashboard needs a PERMISSION_META entry
// (that is what makes it show up in Access Management as its own checkbox).
// A page that is not registered here — and not in the allowlist below — is
// reachable by Super Admin only. So a newly added page can never be silently
// open to, or piggy-back on the permission of, some other page.

/** Pages that intentionally need no page permission. */
const OPEN_DASHBOARD_PATHS: { path: string; exact?: boolean }[] = [
    { path: "/dashboard", exact: true },           // landing page
    { path: "/dashboard/leave-status" },           // "Who's on Leave" — everyone on staff
    { path: "/dashboard/notice-board" },           // staff notice board — everyone on staff views; writes need notice_board_manage
    { path: "/dashboard/typing-game/super-admin" }, // has its own super-admin guard (layout)
];

/** Returned for a /dashboard page that is registered nowhere (Super Admin only). */
export const UNREGISTERED_PAGE = "__unregistered__" as const;

const matchesPath = (pathname: string, path: string, exact?: boolean) =>
    pathname === path || (!exact && pathname.startsWith(path + "/"));

/**
 * The permission required to open `pathname`:
 *  - a PermissionKey when the page is registered in PERMISSION_META,
 *  - null when it is open (allowlisted, or not under /dashboard),
 *  - UNREGISTERED_PAGE when it is a dashboard page nobody registered.
 * The most specific (longest) registered path wins.
 */
export function getRequiredPermission(pathname: string): PermissionKey | typeof UNREGISTERED_PAGE | null {
    if(pathname==='/dashboard/competitions/create' || (/^\/dashboard\/competitions\/[^/]+$/.test(pathname) && !['groups','corrections'].includes(pathname.split('/').pop()!)))return 'competitions_view';
    if (pathname !== "/dashboard" && !pathname.startsWith("/dashboard/")) return null;

    if (matchesPath(pathname, "/dashboard/live-chat")) return "crm_supervisor";
    // Leave Portal mapping/sync is part of leave management (no separate checkbox).
    if (matchesPath(pathname, "/dashboard/admin/leave-portal")) return "admin_leave";

    const entries = (Object.entries(PERMISSION_META) as [PermissionKey, PermissionMeta][])
        .sort((a, b) => b[1].path.length - a[1].path.length);
    for (const [key, meta] of entries) {
        if (matchesPath(pathname, meta.path, meta.exact)) return key;
    }
    if (OPEN_DASHBOARD_PATHS.some((o) => matchesPath(pathname, o.path, o.exact))) return null;
    return UNREGISTERED_PAGE;
}

export const PERMISSION_GROUPS: { key: PermissionGroup; label: string }[] = [
    { key: "teacher", label: "Teacher Features" },
    { key: "management", label: "Management" },
    { key: "admin", label: "Admin Features" },
    { key: "system", label: "System" },
];

export const ALL_PERMISSION_KEYS = Object.keys(PERMISSION_META) as PermissionKey[];

/**
 * Keys that reach beyond the holder's own course. For admins only, never a
 * default, and only someone who already holds one (or the super admin) may
 * give it or take it away; otherwise any course's admin could hand
 * themselves the other courses' data from Access Management.
 */
export const CROSS_COURSE_PERMISSIONS: readonly PermissionKey[] = ["library_central"];

/**
 * The page permissions to save for a user, given what the editor ticked:
 * cross-course keys the editor doesn't hold stay exactly as the user had them.
 */
export function guardCrossCoursePermissions(
    requested: string[],
    current: string[],
    role: string,
    editorHolds: (key: PermissionKey) => boolean
): string[] {
    const isCross = (p: string) => (CROSS_COURSE_PERMISSIONS as readonly string[]).includes(p);
    const kept = role === "admin"
        ? CROSS_COURSE_PERMISSIONS.filter((k) => (editorHolds(k) ? requested : current).includes(k))
        : [];
    return [...requested.filter((p) => !isCross(p)), ...kept];
}

// Special marker stored in the permissions array to indicate the explicit role label.
// Never used as an actual page permission — always filtered out from access checks.
export const ADMIN_TEACHER_MARKER = "__role:admin_teacher";

// Default permissions assigned to a newly created teacher.
// typing_game_teacher (Typing Adventure Teacher Console, incl. mission
// creation) is deliberately excluded — an admin must opt a teacher in
// explicitly via Access Management, it is not granted by default.
export const DEFAULT_TEACHER_PERMISSIONS: PermissionKey[] = [
    'competitions_view','business_incubation',
    "schedule", "routine", "batch_info", "resources", "course_modules",
    "policies", "feedback", "homework", "quiz", "attendance", "teacher_attendance",
    "teachers", "admin_results", "typing_exam", "typing_game_learn",
];

// Default admin permissions (management/admin pages only — no teacher features)
// Includes access_management so a Department Admin (admin role scoped to its
// courseId) can manage users/roles within its own department without
// needing Super Admin intervention. Super Admin still retains platform-wide
// control via admin.tasm-skill.asf.bd.
export const DEFAULT_ADMIN_PERMISSIONS: PermissionKey[] = [
    "business_incubation", "admin_incubation",
    "teachers", "batch_info",
    "admin_panel", "admin_homework", "admin_quiz", "admin_results", "admin_leave", "admin_library",
    "admin_notices", "admin_contact", "admin_resources", "admin_course_modules",
    "admin_deployments", "admin_typing_game", "typing_exam",
    "admin_attendance", "admin_teacher_class_report", "teacher_attendance",
    "admin_routine", "reports", "access_management",
    "admin_competitions", "admin_cv", "admin_batch_forms", "admin_branding",
    "admin_user_management", "typing_game_learn", "notice_board_manage",
];

// Teacher-feature permissions added to admin when "Include teacher features" is checked
export const TEACHER_FEATURE_PERMISSIONS: PermissionKey[] = [
    "schedule", "routine", "resources", "course_modules",
    "policies", "feedback", "homework", "quiz", "attendance", "teacher_attendance",
    "typing_game_teacher", "typing_exam",
];

/** Strip internal metadata markers — only real page keys remain. */
function stripMarkers(perms: string[]): string[] {
    return perms.filter((p) => !p.startsWith("__"));
}

/**
 * Returns effective page permissions for a user.
 * null/empty means role defaults apply (backward compatibility).
 * Internal __markers are always excluded from the result.
 */
export function getEffectivePermissions(
    role: string,
    storedPermissions: string[] | null | undefined
): string[] {
    if (role === "super_admin") return ALL_PERMISSION_KEYS;
    if (!storedPermissions || storedPermissions.length === 0) {
        if (role === "admin") return DEFAULT_ADMIN_PERMISSIONS;
        if (role === "teacher") return DEFAULT_TEACHER_PERMISSIONS;
        return [];
    }
    return stripMarkers(storedPermissions);
}

/**
 * Determine the display role label from DB role + stored permissions.
 * "Admin + Teacher" is stored via ADMIN_TEACHER_MARKER in the permissions array.
 */
export function getDisplayRoleLabel(role: string, storedPermissions: string[] | null | undefined): string {
    if (role === "super_admin") return "Super Admin";
    if (role === "admin" && storedPermissions?.includes(ADMIN_TEACHER_MARKER)) return "Admin + Teacher";
    if (role === "admin") return "Admin";
    return "Teacher";
}

/**
 * True when the account holds the teacher role — a plain Teacher or an
 * "Admin + Teacher". An admin without ADMIN_TEACHER_MARKER is admin-only.
 */
export function hasTeacherRole(role: string, storedPermissions: string[] | null | undefined): boolean {
    if (role === "teacher") return true;
    return role === "admin" && Boolean(storedPermissions?.includes(ADMIN_TEACHER_MARKER));
}

/**
 * Check if a user has a specific permission.
 * Super admins always pass.
 */
export function hasPermission(
    role: string,
    storedPermissions: string[] | null | undefined,
    permission: PermissionKey
): boolean {
    if (role === "super_admin") return true;
    const effective = getEffectivePermissions(role, storedPermissions);
    if (permission === 'competitions_view') return role === 'teacher' || ['competitions_view', 'admin_competitions', 'business_incubation', 'admin_incubation'].some(k => effective.includes(k as PermissionKey));
    return effective.includes(permission);
}
