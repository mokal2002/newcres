import { Card, CardContent } from "@/components/ui/card";

export function StatCard({
  label,
  value,
  icon,
  highlight = false,
}: {
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  highlight?: boolean;
}) {
  return (
    <Card className="py-0 rounded-2xl border-border/80 shadow-xs transition-shadow hover:shadow-sm">
      <CardContent className="p-5 flex items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-medium text-muted-foreground truncate">{label}</p>
          <p
            className={`text-2xl font-bold tracking-tight ${
              highlight ? "text-primary" : "text-foreground"
            }`}
          >
            {value}
          </p>
        </div>
        {icon && (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
            {icon}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
