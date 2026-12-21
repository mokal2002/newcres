import { UsersManager } from "@/components/admin/users-manager";

export default function AdminCustomersPage() {
  return (
    <UsersManager
      roleFilter="CUSTOMER"
      title="Customers"
      description="Inspect customer accounts, booking counts, wallet balances, and account status."
    />
  );
}
