import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

import { NavigationMenu } from "@/components/layout/NavigationMenu";

afterEach(cleanup);

test("opens navigation and closes after choosing a link", () => {
  render(<NavigationMenu><a href="/browse">Browse</a></NavigationMenu>);
  const button = screen.getByRole("button", { name: "Open navigation" });
  expect(button.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByText("Browse"));
  expect(button.getAttribute("aria-expanded")).toBe("false");
});

test("Escape restores focus and outside clicks dismiss the menu", () => {
  render(<NavigationMenu><a href="/browse">Browse</a></NavigationMenu>);
  const button = screen.getByRole("button", { name: "Open navigation" });
  fireEvent.click(button);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  fireEvent.pointerDown(document.body);
  expect(button.getAttribute("aria-expanded")).toBe("false");
});
