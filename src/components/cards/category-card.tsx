import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function CategoryCard({
  name,
  slug,
  description,
  serviceCount,
  icon,
}: {
  name: string;
  slug: string;
  description?: string | null;
  serviceCount: number;
  icon?: React.ReactNode;
}) {
  return (
    <Card className="group py-0 gap-0 rounded-2xl border-border/80 shadow-xs transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md hover:border-primary/30 flex flex-col justify-between">
      <CardHeader className="p-6 pb-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-secondary-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
            {icon ?? <Sparkles className="h-5 w-5" />}
          </div>
          <Badge variant="secondary" className="rounded-full font-medium">
            {serviceCount} {serviceCount === 1 ? "service" : "services"}
          </Badge>
        </div>
        <CardTitle className="text-lg group-hover:text-primary transition-colors">{name}</CardTitle>
        <CardDescription className="line-clamp-2 text-sm leading-relaxed">
          {description || `Browse verified ${name} specialists near you.`}
        </CardDescription>
      </CardHeader>
      <CardFooter className="px-6 pb-5 pt-2">
        <Button variant="ghost" size="sm" asChild className="px-0 gap-1.5 text-primary hover:bg-transparent">
          <Link href={`/categories/${slug}`}>
            Explore {name}
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
