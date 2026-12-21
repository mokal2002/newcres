"use client";

import { useEffect, useState } from "react";
import { Mail, Send } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export default function AdminNewsletterPage() {
  const [emails, setEmails] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [content, setContent] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetch("/api/admin/marketing?kind=newsletter")
      .then((r) => (r.ok ? r.json() : { emails: [] }))
      .then((d) => setEmails(d.emails || []));
  }, []);

  async function sendCampaign(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      const res = await fetch("/api/admin/marketing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "campaign", subject, content }),
      });
      const d = await res.json();
      if (res.ok) {
        toast.success(`Campaign queued for ${d.sent} subscribers`);
        setSubject(""); setContent("");
      } else toast.error("Failed to send campaign");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Newsletter & Campaigns"
        description="View newsletter subscribers and dispatch email updates via configured SMTP."
        breadcrumbs={[{ label: "Marketing" }, { label: "Newsletter" }]}
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Send className="h-4 w-4 text-primary" /> Send Campaign</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={sendCampaign} className="space-y-4">
              <div className="space-y-1.5"><Label>Subject</Label><Input required value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Message</Label><Textarea rows={5} required value={content} onChange={(e) => setContent(e.target.value)} /></div>
              <Button type="submit" disabled={sending || emails.length === 0}>{sending ? "Sending..." : `Send to ${emails.length} Subscribers`}</Button>
            </form>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Mail className="h-4 w-4 text-primary" /> Subscribers ({emails.length})</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2 max-h-80 overflow-y-auto">
            {emails.length === 0 ? <p className="text-sm text-muted-foreground">No subscribers yet.</p> : emails.map((em) => <Badge key={em} variant="secondary">{em}</Badge>)}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
