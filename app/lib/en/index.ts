import common from "./common.ts";
import site from "./site.ts";
import content from "./content.ts";
import nurse from "./nurse.ts";
import admin from "./admin.ts";

// What each app's browser code needs. "content" (articles, service pages, terms) is only read on the server.
export const SITE = { ...common, ...site };
export const NURSE = nurse;
export const ADMIN = admin;
export const ALL = { ...admin, ...nurse, ...content, ...common, ...site };
