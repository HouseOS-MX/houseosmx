import {expect, it} from "vitest";
import {houseNavigation} from "@/config/house-navigation";
import {permissionForProductionPath} from "@/config/access/production-route-permissions";

it("keeps the three direct links and their bookmark directory without a duplicate Three S tab", () => {
  const paths = houseNavigation.flatMap(section => section.items.map(([href]) => href));
  expect(paths).not.toContain("/operations/three-s");
  for (const path of ["/operations/senses", "/operations/signals", "/operations/standards"]) {
    expect(paths.filter(href => href === path)).toHaveLength(1);
  }
  expect(permissionForProductionPath("/operations/three-s")).toBe("OPERATIONS_VIEW");
});
