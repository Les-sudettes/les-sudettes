import { useEffect, useState } from "react";
import { formatShortDate } from "../lib/format.ts";

type Post = {
  id: string;
  caption: string;
  image: string;
  link: string;
  date: string;
};

const INSTAGRAM_URL = "https://www.instagram.com/lessudettesevents/";

// Bloc "Suivez-nous sur Instagram" avec les 2 derniers posts
export default function InstagramSection() {
  const [posts, setPosts] = useState<Post[]>([]);

  useEffect(() => {
    fetch("/api/instagram")
      .then((res) => (res.ok ? res.json() : { posts: [] }))
      .then((data) => setPosts(data.posts ?? []))
      .catch(() => setPosts([])); // si ça ne marche pas, on affiche juste le bouton
  }, []);

  return (
    <section className="mx-auto max-w-4xl px-4 py-16 text-center">
      <h2 className="text-4xl">Suivez-nous sur Instagram ♡</h2>
      <p className="mt-2 font-script text-2xl">@lessudettesevents</p>

      {posts.length > 0 && (
        <div className="mt-8 grid gap-6 sm:grid-cols-2">
          {posts.map((post) => (
            <a
              key={post.id}
              href={post.link}
              target="_blank"
              rel="noopener noreferrer"
              className="card overflow-hidden text-left transition hover:-translate-y-1"
            >
              <img
                src={post.image}
                alt={post.caption ? post.caption.slice(0, 100) : "Post Instagram des Sudettes"}
                className="aspect-square w-full object-cover"
                loading="lazy"
              />
              <div className="p-4">
                <p className="text-xs opacity-70">{formatShortDate(post.date)}</p>
                <p className="mt-1 line-clamp-2 text-sm">{post.caption}</p>
              </div>
            </a>
          ))}
        </div>
      )}

      <a
        href={INSTAGRAM_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-primary mt-8"
      >
        Voir notre Instagram
      </a>
    </section>
  );
}
