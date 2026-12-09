import { describe, expect, test } from "bun:test";
import { resolveStatic } from "../src/server/static.ts";

describe("resolveStatic", () => {
  test("serves index.html for a folder", () => {
    expect(resolveStatic("/")).toEndWith("/public/index.html");
  });

  test("serves assets from the assets folder", () => {
    expect(resolveStatic("/assets/images/logo.png")).toEndWith("/assets/images/logo.png");
  });

  test("refuses paths that climb out of a folder", () => {
    expect(resolveStatic("/../package.json")).toBeNull();
    expect(resolveStatic("/assets/..%2f..%2fpackage.json")).toBeNull();
    expect(resolveStatic("/assets/%2e%2e/README.md")).toBeNull();
  });

  test("refuses paths that are not valid URL encoding", () => {
    expect(resolveStatic("/%E0%A4%A")).toBeNull();
  });
});
