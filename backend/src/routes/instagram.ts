import { Router } from "express";
import { config } from "../lib/config.js";

export const instagramRouter = Router();

export const INSTAGRAM_URL = "https://www.instagram.com/lessudettesevents/";
const NB_POSTS = 2;
const CACHE_MINUTES = 60; // on ne redemande à Instagram qu'une fois par heure

type Post = {
  id: string;
  caption: string;
  image: string;
  link: string;
  date: string;
};

let cache: { posts: Post[]; until: number } = { posts: [], until: 0 };

// Va chercher les 2 derniers posts avec l'API officielle d'Instagram.
// Il faut un INSTAGRAM_ACCESS_TOKEN dans backend/.env (compte Instagram professionnel).
async function fetchLastPosts(): Promise<Post[]> {
  const url = new URL("https://graph.instagram.com/me/media");
  url.searchParams.set("fields", "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp");
  url.searchParams.set("limit", String(NB_POSTS));
  url.searchParams.set("access_token", config.instagramToken);

  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Instagram a répondu ${response.status}`);

  const json = (await response.json()) as {
    data: {
      id: string;
      caption?: string;
      media_type: string;
      media_url: string;
      thumbnail_url?: string;
      permalink: string;
      timestamp: string;
    }[];
  };

  return json.data.slice(0, NB_POSTS).map((p) => ({
    id: p.id,
    caption: p.caption ?? "",
    // pour une vidéo, on affiche sa miniature
    image: p.media_type === "VIDEO" ? (p.thumbnail_url ?? "") : p.media_url,
    link: p.permalink,
    date: p.timestamp,
  }));
}

instagramRouter.get("/", async (_req, res) => {
  // Pas de token : on renvoie juste le lien du compte, le site affiche un bouton "Suivez-nous"
  if (!config.instagramToken) {
    return res.json({ profileUrl: INSTAGRAM_URL, posts: [] });
  }

  if (Date.now() > cache.until) {
    try {
      cache = { posts: await fetchLastPosts(), until: Date.now() + CACHE_MINUTES * 60_000 };
    } catch (err) {
      // Si Instagram ne répond pas, on garde les anciens posts au lieu de planter
      console.error("Instagram :", err);
      cache.until = Date.now() + 5 * 60_000; // on réessaie dans 5 min
    }
  }

  res.json({ profileUrl: INSTAGRAM_URL, posts: cache.posts });
});
