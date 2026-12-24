"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { useState, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import BrandLogo from "@/components/ui/BrandLogo";
import { useBranding } from "@/contexts/BrandingContext";
import { useSidebarNotifications } from "@/hooks/useSidebarNotifications";
import { PermissionKey } from "@/lib/permissions";
import StudentBottomNav from "@/components/layout/StudentBottomNav";
import { useIsAsmApp } from "@/lib/tracking/client";

/** Student pages hidden inside the Android app (the middleware also redirects them). */
const APP_HIDDEN_STUDENT_FEATURES = new Set(["typing_game", "typing_exam"]);

/** Opened in their own tab, like the CRM and Live Chat workspaces. */
const NEW_TAB_HREFS = new Set(["/student-dashboard/crm", "/student-dashboard/live-chat"]);

interface NavItem {
    href: string;
    label: string;
    icon: string;
    permission: PermissionKey | null;
    feature?: string;
    /** Shown to the platform super admin only. */
    superAdminOnly?: boolean;
    /** Hidden when the user has any of these (another door to the same place exists). */
    hideIfAny?: PermissionKey[];
}

interface NavSection {
    id: string;
    title: string;
    icon: string;
    items: NavItem[];
}

const teacherAdminTopNavItems: NavItem[] = [
    { href: "/dashboard/live-chat", label: "Live Chat Training", icon: "\uD83D\uDCAC", permission: "crm_supervisor", feature: "live_chat" },
    { href: "/dashboard/crm", label: "Customer Service CRM", icon: "\uD83C\uDFA7", permission: "crm_supervisor", feature: "crm" },
    { href: "/dashboard/crm/settings", label: "CRM Settings", icon: "\u2699\uFE0F", permission: "crm_admin", feature: "crm" },
    { href: "/dashboard", label: "Dashboard", icon: "🏠", permission: null },
    { href: "/dashboard/notice-board", label: "Notice Board", icon: "📋", permission: null },
    { href: "/dashboard/pronunciation", label: "Bangla Pronunciation", icon: "🗣️", permission: "pronunciation_trainer", feature: "pronunciation" },
    { href: "/dashboard/all-batch-info", label: "All Batch Info", icon: "📊", permission: "batch_info", feature: "batch_info" },
    { href: "/dashboard/admin/contact-messages", label: "Messages", icon: "💬", permission: "admin_contact" },
    { href: "/dashboard/course-modules", label: "Course Modules", icon: "📚", permission: "course_modules", feature: "course_modules" },
    { href: "/dashboard/homework", label: "Homework", icon: "📝", permission: "homework", feature: "homework" },
    { href: "/dashboard/quiz", label: "Quiz", icon: "❓", permission: "quiz", feature: "quiz" },
    { href: "/dashboard/attendance", label: "Attendance", icon: "🗓️", permission: "attendance", feature: "attendance" },
    { href: "/dashboard/teacher-attendance", label: "Teacher Attendance", icon: "🧑‍🏫", permission: "teacher_attendance", feature: "attendance" },
    { href: "/dashboard/leave-status", label: "Who's on Leave", icon: "📋", permission: null, feature: "student_leaves" },
    { href: "/dashboard/student-leaves", label: "Student Leaves", icon: "🏖️", permission: "admin_leave", feature: "student_leaves" },
    { href: "/dashboard/admin/leave-portal", label: "Leave Portal Setup", icon: "🔗", permission: "admin_leave", feature: "leave_portal" },
    { href: "/dashboard/student-leaves/email-alerts", label: "Email Alerts", icon: "📧", permission: "admin_leave", feature: "email_notifications" },
];

const teacherAdminNavSections: NavSection[] = [
    {
        id: "academic_classes",
        title: "Academic & Classes",
        icon: "🎓",
        items: [
            { href: "/dashboard/teachers", label: "Teacher Directory", icon: "👥", permission: "teachers", feature: "teachers" },
            { href: "/dashboard/schedule", label: "Class Schedule", icon: "📅", permission: "schedule", feature: "schedule" },
            { href: "/dashboard/manage-routine", label: "Manage Routine", icon: "📆", permission: "routine", feature: "routine" },
            { href: "/dashboard/admin/course-modules", label: "Course Modules Mgr", icon: "📚", permission: "admin_course_modules", feature: "course_modules" },
            { href: "/dashboard/admin/manage-homework", label: "Manage Homework", icon: "📁", permission: "admin_homework", feature: "homework" },
            { href: "/dashboard/admin/manage-homework/log", label: "Homework Log", icon: "📜", permission: "admin_homework", feature: "homework" },
            { href: "/dashboard/admin/manage-quiz", label: "Manage Quiz", icon: "❓", permission: "admin_quiz", feature: "quiz" },
            { href: "/dashboard/admin/manage-results", label: "Manage Results", icon: "📝", permission: "admin_results", feature: "exam_results" },
        ]
    },
    {
        id: "student_mgmt",
        title: "Student Management",
        icon: "👨‍🎓",
        items: [
            { href: "/dashboard/admin/deployments", label: "Student Deployments", icon: "🚀", permission: "admin_deployments", feature: "deployments" },
            { href: "/dashboard/admin/cv-manager", label: "CV Manager", icon: "📄", permission: "admin_cv", feature: "cv_builder" },
            { href: "/dashboard/admin/student-updates", label: "Student Updates", icon: "🔔", permission: "admin_notices", feature: "student_updates" },
            { href: "/dashboard/admin/library", label: "Book Library", icon: "📚", permission: "admin_library", feature: "library" },
            { href: "/dashboard/admin/library-central", label: "Central Library", icon: "🏛️", permission: "library_central" },
        ]
    },
    {
        id: "resources_activities",
        title: "Resources & Activities",
        icon: "📑",
        items: [
            { href: "/dashboard/competitions", label: "Competitions", icon: "🏆", permission: "competitions_view", feature: "competitions" },
            { href: "/dashboard/resources", label: "Resource Library", icon: "🗂️", permission: "resources", feature: "resources" },
            { href: "/dashboard/admin/resource-management", label: "Admin: Resources", icon: "🗂️", permission: "admin_resources", feature: "resources" },
            { href: "/dashboard/policies", label: "Policy & Minutes", icon: "📋", permission: "policies", feature: "policies" },
            { href: "/dashboard/feedback", label: "Feedback", icon: "💬", permission: "feedback", feature: "feedback" },
        ]
    },
    {
        id: "typing_game",
        title: "Typing Adventure",
        icon: "⌨️",
        items: [
            { href: "/dashboard/typing-game/admin", label: "Admin Console", icon: "⌨️", permission: "admin_typing_game", feature: "typing_game" },
            { href: "/dashboard/typing-game/super-admin", label: "Super Admin (Ads)", icon: "🛡️", permission: null, feature: "typing_game", superAdminOnly: true },
            { href: "/dashboard/typing-game/teacher", label: "Teacher Console", icon: "⌨️", permission: "typing_game_teacher", feature: "typing_game" },
            { href: "/dashboard/typing-game/learn", label: "Typing Practice", icon: "🎯", permission: "typing_game_learn", feature: "typing_game", hideIfAny: ["typing_game_teacher", "admin_typing_game"] },
        ]
    },
    {
        id: "typing_exam",
        title: "Typing Test Exam",
        icon: "📝",
        items: [
            { href: "/dashboard/typing-exam", label: "Manage Exams", icon: "📝", permission: "typing_exam", feature: "typing_exam" },
        ]
    },
    {
        id: "system_admin",
        title: "System Admin",
        icon: "⚙️",
        items: [
            { href: "/dashboard/admin", label: "Admin Panel", icon: "⚙️", permission: "admin_panel" },
            { href: "/dashboard/admin/access-management", label: "Access Management", icon: "🔑", permission: "access_management" },
            { href: "/dashboard/admin/batch-forms", label: "Batch Forms", icon: "📝", permission: "admin_batch_forms", feature: "batch_forms" },
            { href: "/dashboard/admin/attendance-report", label: "Attendance Report", icon: "📈", permission: "admin_attendance", feature: "attendance" },
            { href: "/dashboard/admin/attendance-report/requests", label: "Attendance Requests", icon: "✋", permission: "admin_attendance", feature: "attendance" },
            { href: "/dashboard/admin/teacher-class-report", label: "Teacher Class Report", icon: "🧑‍🏫", permission: "admin_teacher_class_report", feature: "attendance" },
            { href: "/dashboard/admin/reports", label: "Reports & Insights", icon: "📊", permission: "reports", feature: "reports" },
            { href: "/dashboard/settings/branding", label: "Branding & Settings", icon: "🎨", permission: "admin_branding" },
        ]
    }
];

const studentNavItems: NavItem[] = [
    { href: "/student-dashboard/live-chat", label: "Live Chat Training", icon: "\uD83D\uDCAC", permission: null, feature: "live_chat" },
    { href: "/student-dashboard/crm", label: "Customer Service CRM", icon: "\uD83C\uDFA7", permission: null, feature: "crm" },
    { href: "/student-dashboard", label: "Dashboard", icon: "🏠", permission: null },
    { href: "/student-dashboard/pronunciation", label: "Bangla Pronunciation", icon: "🗣️", permission: null, feature: "pronunciation" },
    { href: "/student-dashboard/routine", label: "Class Routine", icon: "🗓️", permission: null },
    { href: "/student-dashboard/resource", label: "Resource", icon: "📚", permission: null, feature: "resources" },
    { href: "/student-dashboard/course-outline", label: "Course Outline", icon: "📋", permission: null, feature: "course_modules" },
    { href: "/student-dashboard/homework", label: "Homework", icon: "📝", permission: null, feature: "homework" },
    { href: "/student-dashboard/quiz", label: "Quiz", icon: "❓", permission: null, feature: "quiz" },
    { href: "/student-dashboard/competitions", label: "Competitions", icon: "🏆", permission: null, feature: "competitions" },
    { href: "/student-dashboard/results", label: "Results", icon: "🎓", permission: null, feature: "exam_results" },
    { href: "/student-dashboard/attendance", label: "My Attendance", icon: "🗓️", permission: null, feature: "attendance" },
    { href: "/student-dashboard/deployments", label: "My Deployments", icon: "🚀", permission: null, feature: "deployments" },
    { href: "/student-dashboard/profile", label: "Profile", icon: "👤", permission: null },
    { href: "/student-dashboard/leave", label: "Leave Request", icon: "🏖️", permission: null, feature: "student_leaves" },
    { href: "/student-dashboard/library", label: "Book Library", icon: "📖", permission: null, feature: "library" },
    { href: "/student-dashboard/feedback", label: "Feedback", icon: "💬", permission: null, feature: "feedback" },
    { href: "/student-dashboard/cv", label: "My CV", icon: "📄", permission: null, feature: "cv_builder" },
    { href: "/student-dashboard/typing-game/dashboard", label: "Typing Adventure", icon: "⌨️", permission: null, feature: "typing_game" },
    { href: "/student-dashboard/typing-exam", label: "Typing Exam", icon: "📝", permission: null, feature: "typing_exam" },
];

interface SidebarProps {
    /**
     * "student" swaps the floating hamburger for the bottom tab bar, whose
     * "More" button opens this same drawer. The student layout passes it
     * explicitly rather than waiting on the profile to load, so the phone
     * chrome is right on first paint.
     */
    variant?: "student";
}

export default function Sidebar({ variant }: SidebarProps = {}) {
    const pathname = usePathname();
    const router = useRouter();
    const { userProfile, logout, loading, hasPermission } = useAuth();
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    // Seeded from the server-resolved branding (course logo, else the global
    // institute logo) so the right logo is there on first paint.
    const branding = useBranding();
    const [siteLogoUrl, setSiteLogoUrl] = useState<string | null>(branding.logoUrl);
    const [features, setFeatures] = useState<Record<string, boolean>>({});
    const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

    // Notifications hook
    const { counts, markPageAsVisited } = useSidebarNotifications();

    // Fetch site settings (logo + name + features)
    const fetchSiteSettings = async () => {
        try {
            const res = await fetch("/api/site-settings");
            if (res.ok) {
                const data = await res.json();
                setSiteLogoUrl(data.logoUrl || null);
                if (data.features && typeof data.features === "object") {
                    setFeatures(data.features);
                }
            }
        } catch {
            // silently fail — defaults will show
        }
    };

    useEffect(() => {
        fetchSiteSettings();
        // Re-fetch when admin saves site settings
        const handler = () => fetchSiteSettings();
        window.addEventListener("site-settings-changed", handler);
        return () => window.removeEventListener("site-settings-changed", handler);
    }, []);

    // Mark current path as visited
    useEffect(() => {
        if (pathname && !loading) {
            markPageAsVisited(pathname);
        }
    }, [pathname, loading, markPageAsVisited]);

    const isStudent = variant === "student" || userProfile?.role === "student";
    const inApp = useIsAsmApp();
    const useBottomNav = variant === "student";

    // While the drawer is open on a phone: the page behind must not scroll,
    // and Escape closes it.
    useEffect(() => {
        if (!isMobileMenuOpen) return;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setIsMobileMenuOpen(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener("keydown", onKeyDown);
        };
    }, [isMobileMenuOpen]);

    const toggleSection = (id: string) => {
        setOpenSections(prev => ({ ...prev, [id]: !prev[id] }));
    };

    // Filter helper function
    const isNavItemAllowed = (item: NavItem) => {
        if (item.superAdminOnly && userProfile?.role !== "super_admin" && !userProfile?.isPlatformSuperAdmin) return false;
        if (!loading && item.hideIfAny?.some((k) => hasPermission(k))) return false;
        if (isStudent && inApp && item.feature && APP_HIDDEN_STUDENT_FEATURES.has(item.feature)) return false;
        if(item.feature === "competitions" && !loading) return (features.competitions !== false || features.business_incubation === true) && (isStudent || hasPermission("competitions_view"));
        if (item.feature === "live_chat" && (loading || features.live_chat !== true || features.crm !== true)) return false;
        if (item.feature === "crm" && (loading || features.crm !== true)) return false;
        if (item.feature === "pronunciation" && (loading || features.pronunciation !== true)) return false;
        if (item.feature === "leave_portal" && (loading || features.leave_portal !== true)) return false;
        if (loading) return true; // show all while loading
        // Leave pages stay when the old leave feature is off but the Leave Portal is on (they open it).
        const leaveViaPortal = item.feature === "student_leaves" && features.leave_portal === true;
        if (item.feature && !leaveViaPortal && Object.keys(features).length > 0) {
            if (item.feature === 'crm' ? features.crm !== true : features[item.feature] === false) return false;
        }
        if (isStudent) return true;
        if (!item.permission) return true; // dashboard — always visible
        return hasPermission(item.permission) || (item.feature === "live_chat" && hasPermission("crm_admin")) || (item.feature === "pronunciation" && hasPermission("pronunciation_admin"));
    };

    // Filter top nav items
    const filteredTopNavItems = (isStudent ? studentNavItems : teacherAdminTopNavItems).filter(isNavItemAllowed);

    // Filter sections for teacher/admin
    const filteredSections = isStudent ? [] : teacherAdminNavSections.map(section => {
        const allowedItems = section.items.filter(isNavItemAllowed);
        return {
            ...section,
            items: allowedItems
        };
    }).filter(section => section.items.length > 0);

    // Auto expand active section if current pathname matches a child link
    useEffect(() => {
        if (!pathname || isStudent) return;
        teacherAdminNavSections.forEach(section => {
            const hasActiveChild = section.items.some(item => item.href === pathname);
            if (hasActiveChild) {
                setOpenSections(prev => ({ ...prev, [section.id]: true }));
            }
        });
    }, [pathname, isStudent]);

    // Handle logout: clear Firebase session and redirect to login
    const handleLogout = async () => {
        try {
            const redirectPath = isStudent ? "/student-login" : "/login";
            await logout();
            router.push(redirectPath);
        } catch (error) {
            console.error("Logout error:", error);
        }
    };

    return (
        <>
            {/* Mobile Menu Button — the student portal uses the bottom tab bar instead */}
            {!useBottomNav && (
                <button
                    onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                    className="lg:hidden fixed top-4 left-4 z-50 p-2 bg-white rounded-lg shadow-md border border-[#e5e7eb]"
                    aria-label="Toggle menu"
                >
                    <svg className="w-6 h-6 text-[#1f2937]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        {isMobileMenuOpen ? (
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        ) : (
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                        )}
                    </svg>
                </button>
            )}

            {/* Overlay for mobile */}
            {isMobileMenuOpen && (
                <div
                    className="lg:hidden fixed inset-0 bg-black/50 z-40"
                    onClick={() => setIsMobileMenuOpen(false)}
                />
            )}

            {/* Sidebar */}
            <aside className={cn(
                "w-64 max-w-[85vw] bg-white border-r border-[#e5e7eb] text-[#1f2937] h-[100dvh] fixed left-0 top-0 flex flex-col z-40 transition-transform duration-300 pb-[env(safe-area-inset-bottom)]",
                // Mobile: slide in/out
                isMobileMenuOpen ? "translate-x-0" : "-translate-x-full",
                // Desktop: always visible
                "lg:translate-x-0"
            )}>
                {/* Logo/Brand — compact row, same height as the top navbar (h-16) so the two borders line up */}
                <div className="relative h-16 flex-shrink-0 px-4 border-b border-[#e5e7eb] flex items-center justify-center">
                    {useBottomNav && (
                        <button
                            type="button"
                            onClick={() => setIsMobileMenuOpen(false)}
                            className="lg:hidden absolute right-2 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center rounded-full text-[#4b5563] hover:bg-[#f3f4f6] cursor-pointer"
                            aria-label="Close menu"
                        >
                            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    )}
                    <Link
                        href={isStudent ? "/student-dashboard" : "/dashboard"}
                        prefetch={true}
                        className="cursor-pointer group flex items-center justify-center h-full"
                        onClick={() => setIsMobileMenuOpen(false)}
                    >
                        {siteLogoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                src={siteLogoUrl}
                                alt="Logo"
                                className="h-10 w-auto max-w-[10rem] object-contain transition-transform duration-300 ease-in-out group-hover:-translate-y-0.5"
                            />
                        ) : (
                            <div suppressHydrationWarning className="bg-[#0D1B2A] rounded-xl px-3 py-1.5 flex items-center shadow-sm transition-all duration-300 ease-in-out group-hover:shadow-md group-hover:-translate-y-0.5">
                                <BrandLogo size={28} primaryColor="#FFFFFF" arrowColor="#4CAF50" />
                            </div>
                        )}
                    </Link>
                </div>

                {/* Navigation */}
                <nav className="flex-1 p-4 overflow-y-auto space-y-3">
                    {/* Top / Direct Nav Items */}
                    <ul className="space-y-1">
                        {filteredTopNavItems.map((item) => {
                            const isActive = pathname === item.href;
                            const badgeCount = counts[item.href] || 0;
                            return (
                                <li key={item.href}>
                                    <Link
                                        href={item.href} target={NEW_TAB_HREFS.has(item.href) ? '_blank' : undefined} rel={NEW_TAB_HREFS.has(item.href) ? 'noopener noreferrer' : undefined}
                                        onClick={() => {
                                            setIsMobileMenuOpen(false);
                                            markPageAsVisited(item.href);
                                        }}
                                        className={cn(
                                            "flex items-center gap-3 px-4 py-2.5 rounded-full transition-all duration-200",
                                            isActive
                                                ? "bg-[#059669] text-white font-medium shadow-xs"
                                                : "text-[#4b5563] hover:bg-[#d1fae5] hover:text-[#1f2937]"
                                        )}
                                    >
                                        <span className="text-xl flex-shrink-0">{item.icon}</span>
                                        <span className="text-sm font-semibold truncate">{item.label}</span>
                                        {badgeCount > 0 && (
                                            <span className="ml-auto bg-red-500 text-white text-xs font-bold px-2 py-0.5 rounded-full animate-in fade-in zoom-in">
                                                {badgeCount > 99 ? '99+' : badgeCount}
                                            </span>
                                        )}
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>

                    {/* Accordion Nav Sections for Admin/Teacher */}
                    {!isStudent && filteredSections.length > 0 && (
                        <div className="pt-2 border-t border-[#e5e7eb] space-y-1.5">
                            {filteredSections.map((section) => {
                                const isOpen = !!openSections[section.id];
                                const sectionBadgeCount = section.items.reduce((acc, item) => acc + (counts[item.href] || 0), 0);
                                const hasActiveChild = section.items.some(item => item.href === pathname);

                                return (
                                    <div key={section.id} className="rounded-xl overflow-hidden">
                                        {/* Section Header Button */}
                                        <button
                                            type="button"
                                            onClick={() => toggleSection(section.id)}
                                            className={cn(
                                                "w-full flex items-center justify-between px-3 py-2 rounded-xl transition-colors duration-200 text-left font-bold text-xs uppercase tracking-wider cursor-pointer",
                                                hasActiveChild
                                                    ? "bg-[#ecfdf5] text-[#047857]"
                                                    : "text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#1f2937]"
                                            )}
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="text-base flex-shrink-0">{section.icon}</span>
                                                <span className="truncate">{section.title}</span>
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                                {!isOpen && sectionBadgeCount > 0 && (
                                                    <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                                                        {sectionBadgeCount > 99 ? '99+' : sectionBadgeCount}
                                                    </span>
                                                )}
                                                <svg
                                                    className={cn(
                                                        "w-4 h-4 transition-transform duration-200 text-gray-400",
                                                        isOpen ? "rotate-180" : "rotate-0"
                                                    )}
                                                    fill="none"
                                                    stroke="currentColor"
                                                    viewBox="0 0 24 24"
                                                >
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                                </svg>
                                            </div>
                                        </button>

                                        {/* Section Items */}
                                        {isOpen && (
                                            <ul className="mt-1 ml-2 space-y-1 border-l-2 border-[#10b981]/20 pl-2 py-0.5">
                                                {section.items.map((item) => {
                                                    const isActive = pathname === item.href;
                                                    const badgeCount = counts[item.href] || 0;
                                                    return (
                                                        <li key={item.href}>
                                                            <Link
                                                                href={item.href} target={NEW_TAB_HREFS.has(item.href) ? '_blank' : undefined} rel={NEW_TAB_HREFS.has(item.href) ? 'noopener noreferrer' : undefined}
                                                                prefetch={true}
                                                                onClick={() => {
                                                                    setIsMobileMenuOpen(false);
                                                                    markPageAsVisited(item.href);
                                                                }}
                                                                className={cn(
                                                                    "flex items-center gap-2 px-3 py-2 rounded-full transition-colors duration-200",
                                                                    isActive
                                                                        ? "bg-[#059669] text-white font-medium shadow-xs"
                                                                        : "text-[#4b5563] hover:bg-[#d1fae5] hover:text-[#1f2937]"
                                                                )}
                                                            >
                                                                <span className="text-lg flex-shrink-0">{item.icon}</span>
                                                                <span className="text-xs font-semibold truncate">{item.label}</span>
                                                                {badgeCount > 0 && (
                                                                    <span className="ml-auto bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                                                                        {badgeCount > 99 ? '99+' : badgeCount}
                                                                    </span>
                                                                )}
                                                            </Link>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </nav>

                {/* Bottom Actions */}
                <div className="p-4 border-t border-[#e5e7eb] space-y-2">
                    {/* Contact Button - Students Only */}
                    {isStudent && (
                        <Link
                            href="/student-dashboard/contact-admin"
                            onClick={() => setIsMobileMenuOpen(false)}
                            className="flex items-center justify-center gap-2 w-full px-4 py-3 bg-[#059669] text-white rounded-lg hover:bg-[#047857] transition-all duration-200 cursor-pointer"
                        >
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                            </svg>
                            <span className="text-sm font-bold">Contact Admin</span>
                        </Link>
                    )}

                    {/* Logout Button */}
                    <button
                        onClick={handleLogout}
                        className="flex items-center gap-3 w-full p-2 bg-[#fee2e2] text-[#dc2626] rounded-xl hover:bg-[#fecaca] transition-all duration-200 cursor-pointer"
                    >
                        <div className="w-10 h-10 rounded-full bg-[#1f2937] flex items-center justify-center text-white font-medium text-lg flex-shrink-0 shadow-inner">
                            {userProfile?.displayName ? userProfile.displayName.charAt(0).toUpperCase() : "U"}
                        </div>
                        <div className="flex items-center gap-2 flex-1 justify-center pr-6">
                            <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                            </svg>
                            <span className="text-base font-bold whitespace-nowrap">Logout</span>
                        </div>
                    </button>
                </div>
            </aside>

            {useBottomNav && (
                <StudentBottomNav
                    pathname={pathname}
                    features={features}
                    isMoreOpen={isMobileMenuOpen}
                    onMore={() => setIsMobileMenuOpen((open) => !open)}
                    onNavigate={(href) => {
                        setIsMobileMenuOpen(false);
                        markPageAsVisited(href);
                    }}
                />
            )}
        </>
    );
}
