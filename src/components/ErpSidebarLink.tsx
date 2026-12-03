"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";

interface Props {
  href: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}

export default function ErpSidebarLink({ href, icon, children }: Props) {
  const pathname = usePathname();
  const active = href === "/erp" ? pathname === "/erp" : pathname === href || pathname.startsWith(href + "/");

  return (
    <Link
      href={href}
      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm whitespace-nowrap transition-colors group ${
        active
          ? "bg-lilac-50 text-lilac-700 font-semibold"
          : "text-ink-800 hover:bg-lilac-50 hover:text-lilac-700"
      }`}
    >
      <span className={active ? "text-lilac-600" : "text-ink-400 group-hover:text-lilac-600 transition-colors"}>
        {icon}
      </span>
      <span className="flex-1">{children}</span>
      <ChevronRight
        size={12}
        className={active ? "opacity-60 text-lilac-600" : "opacity-0 group-hover:opacity-40 transition-opacity"}
      />
    </Link>
  );
}
