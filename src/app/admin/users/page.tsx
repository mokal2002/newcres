import { UsersManager } from "@/components/admin/users-manager";

export default function AdminUsersPage() {
  return (
    <UsersManager
      title="All Users"
      description="Manage all customer, provider, staff, and admin accounts across Crescent."
    />
  );
}
