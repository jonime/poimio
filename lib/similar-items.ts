export interface SimilarItem {
  id: string;
  url: string;
  title: string;
  source_name: string;
  language: "fi" | "en";
  type: "article" | "video";
  published_at: string;
  similarity: number;
}
