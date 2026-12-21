import { Card, CardContent } from "@/components/ui/card";

export function EmptyStateCard({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="rounded-2xl border-dashed border-border bg-muted/20 shadow-none">
      <CardContent className="py-12 px-6 text-center flex flex-col items-center gap-3">
        {icon && (
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground">
            {icon}
          </div>
        )}
        <div className="space-y-1 max-w-md">
          <p className="font-semibold text-base text-foreground">{title}</p>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {action && <div className="pt-2">{action}</div>}
      </CardContent>
    </Card>
  );
}
