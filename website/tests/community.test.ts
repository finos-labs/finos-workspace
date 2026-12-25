import assert from "node:assert/strict";
import { test } from "node:test";
import { community, communityMenuItem } from "../src/data/community.ts";

const link = { name: "Email group", action: "Join the email group", text: "Ask questions.", url: null };

test("a community item without an address is text in the menu, never a link", () => {
  const item = communityMenuItem(link);
  assert.ok(!("href" in item));
  assert.match(item.value ?? "", /Coming soon/);
  assert.doesNotMatch(item.value ?? "", /<a\b|href/);
});

test("a community item with an address is a link in the menu", () => {
  assert.deepEqual(communityMenuItem({ ...link, url: "https://example.com/group" }), {
    label: "Email group",
    href: "https://example.com/group",
  });
});

test("every address in the community list is a web or email address", () => {
  for (const { name, url } of community) assert.ok(url === null || /^(https:\/\/|mailto:)/.test(url), name);
});
