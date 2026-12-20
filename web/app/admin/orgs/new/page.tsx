import { CreateOrgForm } from "@/components/admin/forms";

export default function NewOrgPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">New client</h1>
      <CreateOrgForm />
    </div>
  );
}
