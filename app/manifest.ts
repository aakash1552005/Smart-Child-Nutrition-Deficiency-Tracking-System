import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Karnataka CNIT Portal · Child Nutrition Intelligence",
    short_name: "CNIT Portal",
    description:
      "Offline-capable Anganwadi field surveillance, WHO LMS growth tracking, and clinical risk triage portal for Karnataka WCD Dept.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#0b1220",
    theme_color: "#0d9488",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
