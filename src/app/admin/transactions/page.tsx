import { PaymentsView } from "@/components/admin/payments-view";

export default function AdminTransactionsPage() {
  return (
    <PaymentsView
      view="transactions"
      title="Sales Transactions"
      description="Complete marketplace payment ledger across Stripe, bank transfers, and offline methods."
    />
  );
}
