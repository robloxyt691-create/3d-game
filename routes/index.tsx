import { createFileRoute } from "@tanstack/react-router";

import { Game } from "@/game/Game";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Gridwalk — a 3D walk across an endless grid" },
      {
        name: "description",
        content: "Run, jump and look around on a flat gridded ground in a small three.js game.",
      },
      { property: "og:title", content: "Gridwalk — a 3D walk across an endless grid" },
      {
        property: "og:description",
        content: "Run, jump and look around on a flat gridded ground in a small three.js game.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Game,
});
