import LibraryAdmin from "@/components/library/LibraryAdmin";

export default function SuperAdminLibraryPage() {
    return (
        <div className="p-4 sm:p-6">
            <LibraryAdmin scope="central" />
        </div>
    );
}
