"use client";

import { useEffect, useState } from "react";

/** The glass behind the header: invisible at the top of the page, it fades in once the page scrolls. */
export function HeaderGlass() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  // The blur is set inline: the CSS build drops backdrop-filter from the stylesheet.
  return (
    <div
      aria-hidden
      data-scrolled={scrolled}
      className="header-glass absolute inset-0 -z-10"
      style={{ backdropFilter: "blur(24px) saturate(1.6)", WebkitBackdropFilter: "blur(24px) saturate(1.6)" }}
    />
  );
}
