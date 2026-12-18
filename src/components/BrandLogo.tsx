import Link from "next/link";

interface BrandLogoProps {
  href?: string;
  size?: "sm" | "md";
}

export function BrandLogo({ href = "/", size = "md" }: BrandLogoProps) {
  const titleClass = size === "sm" ? "text-lg" : "text-xl";

  return (
    <Link href={href} className="inline-flex items-center gap-2">
      <span className="inline-block px-2 py-0.5 bg-[#3A7D6B] text-white font-bold text-sm rounded">
        N
      </span>
      <span className={`${titleClass} font-bold text-[#1E3A4C]`}>Nefes</span>
    </Link>
  );
}
