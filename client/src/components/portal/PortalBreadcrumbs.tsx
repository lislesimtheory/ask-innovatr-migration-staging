import { Fragment } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";

type PortalBreadcrumbItem = {
  label: string;
  href?: string;
};

type PortalBreadcrumbsProps = {
  items: readonly PortalBreadcrumbItem[];
  className?: string;
  textColor?: string;
};

export function PortalBreadcrumbs({ items, className, textColor }: PortalBreadcrumbsProps) {
  const [, setLocation] = useLocation();

  const linkColor = textColor ?? "#A89078";
  const pageColor = textColor ? "rgba(255,255,255,0.9)" : "#1E1B3A";
  const sepColor  = textColor ? "rgba(255,255,255,0.35)" : "#C9B99A";

  return (
    <Breadcrumb className={cn("mb-3", className)}>
      <BreadcrumbList className="gap-1.5 text-xs font-semibold sm:gap-1.5" style={{ color: linkColor }}>
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <Fragment key={`${item.label}-${index}`}>
              <BreadcrumbItem className="gap-1.5">
                {item.href && !isLast ? (
                  <BreadcrumbLink
                    href={item.href}
                    style={{ color: linkColor }}
                    onClick={(event) => {
                      event.preventDefault();
                      setLocation(item.href!);
                    }}
                  >
                    {item.label}
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className="font-semibold" style={{ color: pageColor }}>
                    {item.label}
                  </BreadcrumbPage>
                )}
              </BreadcrumbItem>
              {!isLast && <BreadcrumbSeparator style={{ color: sepColor }} />}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
