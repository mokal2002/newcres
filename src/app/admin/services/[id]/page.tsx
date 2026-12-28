import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, ExternalLink } from "lucide-react";
import { ssrApiGet } from "@/lib/ssr-api";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/format";

export default async function AdminViewServicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const res = await ssrApiGet<{
    service: {
      id: string;
      slug: string;
      title: string;
      description: string;
      price: number | string;
      currency: string;
      status: string;
      featured: boolean;
      instantBooking: boolean;
      includes: string[];
      durationMinutes: number;
      city: string | null;
      address: string | null;
      createdAt: string;
      category: { name: string };
      provider: {
        name: string;
        email: string;
        businessName: string | null;
        isVerifiedProvider: boolean;
      };
      _count: { bookings: number; reviews: number };
    };
  }>(`/admin/services/${encodeURIComponent(id)}`, { forwardSessionCookie: true });

  const service = res.data?.service ?? null;

  if (!service) notFound();

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={service.title}
        description={`Owned by ${service.provider.businessName || service.provider.name} (${service.provider.email})`}
        breadcrumbs={[
          { label: "Marketplace" },
          { label: "Services", href: "/admin/services" },
          { label: "View Service" },
        ]}
        actions={
          <>
            <Button variant="outline" size="sm" asChild className="gap-1.5">
              <Link href={`/services/${service.slug}`}>
                <ExternalLink className="h-4 w-4" /> Public Listing
              </Link>
            </Button>
            <Button size="sm" asChild className="gap-1.5">
              <Link href={`/admin/services/${service.id}/edit`}>
                <Pencil className="h-4 w-4" /> Edit Service
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 rounded-2xl border-border/80 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base">Service Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge>{service.status}</Badge>
              <Badge variant="secondary">{service.category.name}</Badge>
              {service.featured && <Badge variant="outline">Featured</Badge>}
              {service.instantBooking && <Badge variant="outline">Instant Booking</Badge>}
            </div>
            <p className="text-sm text-muted-foreground whitespace-pre-line">{service.description}</p>
            {service.includes.length > 0 && (
              <div>
                <p className="text-xs font-semibold mb-2">Included</p>
                <ul className="list-disc pl-5 text-sm text-muted-foreground space-y-1">
                  {service.includes.map((inc, i) => (
                    <li key={i}>{inc}</li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base">Metadata &amp; Stats</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Price</span>
              <span className="font-semibold">{formatCurrency(Number(service.price))}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Duration</span>
              <span>{service.durationMinutes} mins</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">City</span>
              <span>{service.city || "—"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total Bookings</span>
              <span>{service._count.bookings}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total Reviews</span>
              <span>{service._count.reviews}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Created</span>
              <span>{formatDate(service.createdAt)}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
