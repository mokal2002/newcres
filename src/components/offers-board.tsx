"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, MapPin, DollarSign, MessageSquare } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { formatCurrency, formatDate } from "@/lib/format";
import { toast } from "sonner";

interface OfferItem {
  id: string;
  title: string;
  description: string;
  budget: string | number | null;
  location: string | null;
  status: string;
  createdAt: string;
  customer: { id: string; name: string };
  category: { id: string; name: string } | null;
  quotes: {
    id: string;
    quotedPrice: string | number;
    message: string;
    provider: { id: string; name: string; businessName: string | null };
  }[];
}

export function OffersBoard({
  initialOffers,
  categories,
  userRole,
}: {
  initialOffers: OfferItem[];
  categories: { id: string; name: string }[];
  userRole: string | null;
}) {
  const router = useRouter();
  const [offers, setOffers] = useState(initialOffers);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [budget, setBudget] = useState("");
  const [location, setLocation] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id || "");

  const [quoteOfferId, setQuoteOfferId] = useState<string | null>(null);
  const [quotePrice, setQuotePrice] = useState("");
  const [quoteMsg, setQuoteMsg] = useState("");

  async function refreshOffers() {
    const res = await fetch("/api/offers");
    if (res.ok) {
      const d = await res.json();
      setOffers(d.offers || []);
    }
  }

  async function createOffer(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/offers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        description,
        budget: budget ? Number(budget) : undefined,
        location: location || undefined,
        categoryId: categoryId || undefined,
      }),
    });
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    if (!res.ok) {
      const d = await res.json();
      toast.error(d.error || "Could not post request");
      return;
    }
    toast.success("Service request posted!");
    setOpen(false);
    setTitle("");
    setDescription("");
    refreshOffers();
  }

  async function submitQuote(e: React.FormEvent) {
    e.preventDefault();
    if (!quoteOfferId) return;
    const res = await fetch("/api/offers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerId: quoteOfferId,
        quotedPrice: Number(quotePrice),
        message: quoteMsg,
      }),
    });
    if (!res.ok) {
      const d = await res.json();
      toast.error(d.error || "Failed to send quote");
      return;
    }
    toast.success("Quote sent to customer!");
    setQuoteOfferId(null);
    setQuotePrice("");
    setQuoteMsg("");
    refreshOffers();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Service Requests &amp; Offers</h1>
          <p className="text-muted-foreground mt-1">
            Post a custom service request and receive quotes from verified Crescent providers
          </p>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button className="gap-1.5 rounded-full">
              <Plus className="h-4 w-4" /> Post a Request
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Post Custom Service Request</DialogTitle>
            </DialogHeader>
            <form onSubmit={createOffer} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="of-title">Request Title</Label>
                <Input
                  id="of-title"
                  required
                  placeholder="e.g. Need kitchen sink pipe replacement"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="of-cat">Category</Label>
                  <select
                    id="of-cat"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="of-budget">Budget (GBP)</Label>
                  <Input
                    id="of-budget"
                    type="number"
                    placeholder="150"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="of-loc">Location</Label>
                <Input
                  id="of-loc"
                  placeholder="City or postcode"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="of-desc">Details</Label>
                <Textarea
                  id="of-desc"
                  rows={4}
                  required
                  minLength={15}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full">
                Publish Request
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {offers.length === 0 ? (
        <EmptyStateCard
          icon={<MessageSquare className="h-6 w-6" />}
          title="No open service requests yet"
          description='Click "Post a Request" to describe your job and receive quotes from verified Crescent providers.'
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {offers.map((offer) => (
            <Card
              key={offer.id}
              className="rounded-2xl border-border/80 shadow-xs hover:shadow-md transition-all"
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-lg">{offer.title}</CardTitle>
                  <Badge variant="secondary">{offer.status}</Badge>
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                  {offer.category && <span>{offer.category.name}</span>}
                  {offer.location && (
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {offer.location}
                    </span>
                  )}
                  {offer.budget && (
                    <span className="flex items-center gap-1 font-semibold text-foreground">
                      <DollarSign className="h-3.5 w-3.5" /> Budget: {formatCurrency(offer.budget)}
                    </span>
                  )}
                  <span>{formatDate(offer.createdAt)}</span>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">{offer.description}</p>

                {offer.quotes.length > 0 && (
                  <div className="space-y-2 border-t pt-3">
                    <p className="text-xs font-semibold">Quotes ({offer.quotes.length})</p>
                    {offer.quotes.map((q) => (
                      <div key={q.id} className="rounded-lg bg-muted/50 p-3 text-xs space-y-1">
                        <div className="flex justify-between font-semibold">
                          <span>{q.provider.businessName || q.provider.name}</span>
                          <span className="text-primary">{formatCurrency(q.quotedPrice)}</span>
                        </div>
                        <p className="text-muted-foreground">{q.message}</p>
                      </div>
                    ))}
                  </div>
                )}

                {(userRole === "PROVIDER" || userRole === "ADMIN" || userRole === "SUPER_ADMIN") && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setQuoteOfferId(offer.id)}
                    className="gap-1.5"
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Submit Quote
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={Boolean(quoteOfferId)} onOpenChange={() => setQuoteOfferId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit Provider Quote</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitQuote} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="q-price">Quoted Price (GBP)</Label>
              <Input
                id="q-price"
                type="number"
                required
                min={1}
                value={quotePrice}
                onChange={(e) => setQuotePrice(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="q-msg">Proposal Message</Label>
              <Textarea
                id="q-msg"
                rows={3}
                required
                value={quoteMsg}
                onChange={(e) => setQuoteMsg(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full">
              Send Quote
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
