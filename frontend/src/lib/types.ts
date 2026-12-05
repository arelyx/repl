export interface User {
  id: number;
  email: string;
  username: string;
  display_name: string | null;
}

export type TemplateCategory = "language" | "web" | "gui" | "static" | "framework";

export interface Template {
  slug: string;
  name: string;
  description: string;
  language: string;
  category: TemplateCategory;
  icon: string;
  run: string;
  gui: boolean;
  port: number | null;
}

export type Role = "owner" | "editor" | "viewer";

export interface ReplConfig {
  run: string;
  entrypoint: string | null;
  gui: boolean;
  port: number | null;
}

export interface Repl {
  id: string;
  name: string;
  description: string | null;
  template: string;
  language: string;
  is_public: boolean;
  owner: { id: number; username: string; display_name: string | null };
  role: Role;
  forked_from: string | null;
  created_at: string;
  updated_at: string;
  config: ReplConfig;
}

export type ContainerStatus = "running" | "stopped" | "missing";

export interface FileNode {
  path: string;
  type: "file" | "dir";
  size: number;
}

export interface FileContent {
  path: string;
  content: string;
  encoding: "utf-8" | "base64";
}

/** One match from GET /repls/{id}/search. Columns are 1-based UTF-16 code units, as Monaco counts. */
export interface SearchMatch {
  path: string;
  line: number;
  col: number;
  /** The line, cut to 300 characters around the match and without leading indentation. */
  text: string;
  /** Where the match sits in `text` (0-based) and how long it is. */
  match_start: number;
  match_len: number;
}

export interface SearchResult {
  matches: SearchMatch[];
  /** "limit": stopped at 500 matches; "time": ran out of the time budget. */
  truncated: "limit" | "time" | null;
}

export interface GitChange {
  path: string;
  status: string;
}

export interface GitStatus {
  branch: string;
  changes: GitChange[];
}

export interface GitCommit {
  sha: string;
  short_sha: string;
  message: string;
  author_name: string;
  author_email: string;
  date: string;
}

export interface Collaborator {
  user: Omit<User, "email">;
  role: "viewer" | "editor";
}

/** A repl's environment variable (Secrets panel). Only editors and owners can list them. */
export interface Secret {
  key: string;
  value: string;
  updated_at: string;
}

export interface PortsResponse {
  ports: number[];
  preview_base: string;
}
