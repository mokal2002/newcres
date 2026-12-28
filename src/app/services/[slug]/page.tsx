import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, Star, CheckCircle2, Phone, Mail, ShieldCheck, ArrowLeft } from "lucide-react";
import { getSsrSessionUser, ssrApiGet, type SsrServiceCardItem } from "@/lib/ssr-api";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { BookingWidget } from "@/components/booking-widget";
import { MessageProviderButton } from "@/components/message-provider-button";
import { ServiceCard } from "@/components/service-card";
import { getEffectiveServicePinCodes } from "@/lib/pincode";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ServiceDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  interface SsrServiceDetail {
    id: string;
    slug: string;
    title: string;
    description: string;
    shortDescription: string | null;
    price: number | string;
    priceType: string;
    currency: string;
    durationMinutes: number;
    status: string;
    featured: boolean;
    instantBooking: boolean;
    ratingAvg: number;
    ratingCount: number;
    imageUrl: string | null;
    images: string[];
    gallery: string[];
    includes: string[];
    phone: string | null;
    email: string | null;
    city: string | null;
    address: string | null;
    country: string | null;
    categoryId: string;
    servicePinCodes: string[];
    inheritProviderPinCodes: boolean;
    category: { id: string; name: string; slug: string };
    provider: {
      id: string;
      name: string;
      businessName: string | null;
      avatarUrl: string | null;
      bio: string | null;
      city: string | null;
      country: string | null;
      isVerifiedProvider: boolean;
      servicePinCodes: string[];
      staffMembers: Array<{ id: string; name: string; role: string }>;
    };
    reviews: Array<{
      id: string;
      rating: number;
      comment: string;
      reply: string | null;
      createdAt: string;
      author: { id: string; name: string; avatarUrl: string | null };
    }>;
  }

  const [user, serviceRes] = await Promise.all([
    getSsrSessionUser(),
    ssrApiGet<{ service: SsrServiceDetail }>(`/services/${encodeURIComponent(slug)}`, {
      forwardSessionCookie: true,
    }),
  ]);

  const service = serviceRes.data?.service ?? null;

  if (!service) {
    notFound();
  }

  const relatedRes = service.category?.slug
    ? await ssrApiGet<{
        services: SsrServiceCardItem[];
      }>(`/services?category=${encodeURIComponent(service.category.slug)}&limit=5`)
    : null;

  const relatedServices = (relatedRes?.data?.services ?? [])
    .filter((s) => s.id !== service.id)
    .slice(0, 4);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />

      <main className="flex-1 container mx-auto px-4 py-8">
        <Link
          href="/services"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-6"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Services
        </Link>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left Content */}
          <div className="lg:col-span-2 space-y-6">
            {/* Gallery */}
            <div className="overflow-hidden rounded-2xl border bg-muted aspect-[16/9]">
              {service.gallery[0] ? (
                <img
                  src={service.gallery[0]}
                  alt={service.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary/15 via-muted to-accent/40">
                  <span className="text-lg font-semibold text-muted-foreground">
                    {service.category.name}
                  </span>
                </div>
              )}
            </div>

            {/* Header */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{service.category.name}</Badge>
                {service.city && (
                  <span className="flex items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="h-4 w-4 text-primary" />
                    {service.address ? `${service.address}, ${service.city}` : service.city}
                  </span>
                )}
                <span className="flex items-center gap-1 text-sm font-medium ml-auto">
                  <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                  {service.ratingAvg > 0 ? service.ratingAvg.toFixed(1) : "New"} (
                  {service.ratingCount} reviews)
                </span>
              </div>
              <h1 className="text-3xl font-bold tracking-tight">{service.title}</h1>
            </div>

            {/* Description */}
            <Card className="rounded-2xl border-border/80 shadow-xs">
              <CardHeader>
                <CardTitle>Service Overview</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-muted-foreground leading-relaxed whitespace-pre-line">
                  {service.description}
                </p>

                {service.includes.length > 0 && (
                  <div className="pt-2">
                    <h3 className="font-semibold text-sm mb-2">What&apos;s Included</h3>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {service.includes.map((inc, idx) => (
                        <li key={idx} className="flex items-center gap-2 text-sm">
                          <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                          <span>{inc}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Provider Card */}
            <Card className="rounded-2xl border-border/80 shadow-xs">
              <CardHeader>
                <CardTitle>About the Provider</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <Avatar className="h-14 w-14">
                    <AvatarImage src={service.provider.avatarUrl || undefined} />
                    <AvatarFallback className="bg-primary/10 text-primary font-semibold">
                      {service.provider.name.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/providers/${service.provider.id}`}
                        className="font-semibold text-lg hover:text-primary"
                      >
                        {service.provider.businessName || service.provider.name}
                      </Link>
                      {service.provider.isVerifiedProvider && (
                        <ShieldCheck className="h-4 w-4 text-primary" />
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {service.provider.city || "Local & On-Demand"}
                    </p>
                    <div className="flex flex-wrap gap-3 mt-1.5 text-xs text-muted-foreground">
                      {service.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5" /> {service.phone}
                        </span>
                      )}
                      {service.email && (
                        <span className="flex items-center gap-1">
                          <Mail className="h-3.5 w-3.5" /> {service.email}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <MessageProviderButton
                    providerId={service.provider.id}
                    serviceId={service.id}
                    serviceTitle={service.title}
                  />
                  <Link
                    href={`/providers/${service.provider.id}`}
                    className="text-sm font-medium text-primary hover:underline"
                  >
                    View Profile →
                  </Link>
                </div>
              </CardContent>
            </Card>

            {/* Reviews */}
            <Card className="rounded-2xl border-border/80 shadow-xs">
              <CardHeader>
                <CardTitle>Customer Reviews ({service.reviews.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {service.reviews.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No reviews yet. Be the first to review after booking!
                  </p>
                ) : (
                  service.reviews.map((review) => (
                    <div key={review.id} className="border-b last:border-0 pb-4 last:pb-0 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={review.author.avatarUrl || undefined} />
                            <AvatarFallback>
                              {review.author.name.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="text-sm font-semibold">{review.author.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {formatDate(review.createdAt)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5">
                          {Array.from({ length: review.rating }).map((_, i) => (
                            <Star key={i} className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          ))}
                        </div>
                      </div>
                      <p className="text-sm text-muted-foreground">{review.comment}</p>
                      {review.reply && (
                        <div className="ml-6 rounded-lg bg-muted/60 p-3 text-xs">
                          <span className="font-semibold">Provider Reply: </span>
                          {review.reply}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right Booking Sidebar */}
          <div>
            <BookingWidget
              serviceId={service.id}
              price={Number(service.price)}
              priceType={service.priceType}
              instantBooking={service.instantBooking}
              durationMinutes={service.durationMinutes}
              staffMembers={service.provider.staffMembers}
              effectivePinCodes={getEffectiveServicePinCodes(service, service.provider)}
              isLoggedIn={Boolean(user)}
            />
          </div>
        </div>

        {relatedServices.length > 0 && (
          <section className="mt-14 space-y-6">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Related Services</h2>
              <p className="text-sm text-muted-foreground mt-1">
                More top-rated {service.category.name} services on Crescent
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {relatedServices.map((rel) => (
                <ServiceCard
                  key={rel.id}
                  service={{ ...rel, price: Number(rel.price) }}
                />
              ))}
            </div>
          </section>
        )}
      </main>

      <Footer />
    </div>
  );
}
