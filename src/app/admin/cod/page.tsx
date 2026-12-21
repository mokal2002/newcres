import { PaymentsView } from "@/components/admin/payments-view";

export default function AdminCodPage() {
  return (
    <PaymentsView
      view="cod"
      title="Cash on Delivery"
      description="Track and reconcile Cash-on-Delivery booking collections."
      allowVerify
    />
  );
}
