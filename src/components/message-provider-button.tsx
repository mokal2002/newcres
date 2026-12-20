"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export function MessageProviderButton({
  providerId,
  serviceId,
  serviceTitle,
}: {
  providerId: string;
  serviceId?: string;
  serviceTitle?: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleStartChat() {
    setLoading(true);
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientId: providerId,
          serviceId,
          content: serviceTitle
            ? `Hi! I have a question about "${serviceTitle}".`
            : "Hi! I would like to inquire about your services.",
        }),
      });
      if (res.status === 401) {
        toast.error("Please sign in to message this provider.");
        router.push("/login");
        return;
      }
      if (!res.ok) {
        const d = await res.json();
        toast.error(d.error || "Could not start conversation");
        return;
      }
      router.push("/dashboard?tab=messages");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={handleStartChat} disabled={loading} className="gap-1.5">
      <MessageSquare className="h-4 w-4" />
      {loading ? "Opening..." : "Message Provider"}
    </Button>
  );
}
