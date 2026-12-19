import Link from "next/link";

interface BrandLogoProps {
  href?: string;
  size?: "sm" | "md";
}

export function BrandLogo({ href = "/", size = "md" }: BrandLogoProps) {
  const heightClass = size === "sm" ? "h-8" : "h-10";

  return (
    <Link href={href} className="inline-flex items-center">
      <img
        src="/logo.png"
        alt="AIODiary"
        className={`${heightClass} w-auto object-contain`}
      />
    </Link>
  );
}
