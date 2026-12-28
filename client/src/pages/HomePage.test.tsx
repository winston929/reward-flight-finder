import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { MemoryRouter } from "react-router";
import HomePage from "./HomePage";

jest.mock("react-datepicker", () => ({
  default: ({ onChange, selected }: { onChange: (date: Date | null) => void; selected: Date | null }) => (
    <input
      aria-label="Expiration (optional)"
      value={selected ? selected.toISOString() : ""}
      onChange={() => onChange(new Date())}
    />
  ),
}));

describe("HomePage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    globalThis.fetch = jest.fn(async () =>
      ({
        ok: true,
        json: async () => ({ data: [] }),
      }) as Response,
    ) as unknown as typeof fetch;
  });

  it("loads saved links from API on mount", async () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith("http://localhost:8000/short-urls?limit=50&offset=0");
    });
  });

  it("shows validation error for invalid long URL", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

     await user.type(screen.getByLabelText("Long URL"), "javascript:alert(1)");
    await user.click(screen.getByRole("button", { name: "Generate short URL" }));

    expect(await screen.findByText("Enter a valid URL starting with http:// or https://")).toBeTruthy();
  });
});
