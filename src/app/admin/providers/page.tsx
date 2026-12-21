import { UsersManager } from "@/components/admin/users-manager";

export default function AdminProvidersPage() {
  return (
    <UsersManager
      roleFilter="PROVIDER"
      title="Service Providers"
      description="Verify, suspend, and inspect independent pros and service businesses."
    />
  );
}
