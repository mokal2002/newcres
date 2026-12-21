import { PaymentsView } from "@/components/admin/payments-view";

export default function AdminBankTransfersPage() {
  return (
    <PaymentsView
      view="bank-transfers"
      title="Bank Transfers"
      description="Verify manual bank transfer receipts before confirming bookings."
      allowVerify
    />
  );
}
