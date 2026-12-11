import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import AddUsersSelect from "~/components/AdminRoles/AddUsersSelect";

vi.mock("@radix-ui/react-dropdown-menu", () => {
  const React = require("react");
  const DropdownContext = React.createContext({
    open: false,
    setOpen: (_: boolean) => {},
  });

  return {
    Root: ({
      children,
      open: openProp,
      onOpenChange,
    }: {
      children?: ReactNode;
      open?: boolean;
      onOpenChange: (open: boolean) => void;
    }) => {
      const [openLocal, setOpenLocal] = React.useState(false);
      const open = openProp ?? openLocal;
      const setOpen = (next: boolean) => {
        setOpenLocal(next);
        onOpenChange?.(next);
      };
      return (
        <DropdownContext.Provider value={{ open, setOpen }}>
          {children}
        </DropdownContext.Provider>
      );
    },
    Trigger: ({
      children,
      asChild,
      disabled,
      ...rest
    }: ComponentProps<"button"> & { asChild?: boolean }) => {
      const { setOpen } = React.useContext(DropdownContext);
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen(true)}
          {...rest}
        >
          {children}
        </button>
      );
    },
    Portal: ({ children }: { children?: ReactNode }) => {
      const { open } = React.useContext(DropdownContext);
      return open ? children : null;
    },
    Content: ({
      children,
      className,
    }: {
      children?: ReactNode;
      className?: string;
    }) => (
      <div data-testid="dropdown-content" className={className}>
        {children}
      </div>
    ),
    Group: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Sub: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    SubTrigger: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    SubContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    RadioGroup: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    CheckboxItem: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    RadioItem: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Label: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Separator: () => <hr />,
    ItemIndicator: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Item: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  };
});

vi.mock("~/components/Icon", () => ({
  default: ({ id }: { id: string }) => <span data-testid={`icon-${id}`} />,
}));

const users = [
  { name: "Alice Admin", email: "alice@example.com" },
  { name: "Alex Apple", email: "alex@example.com" },
  { name: "Bob Builder", email: "bob@example.com" },
];

function setup(extra?: {
  value?: string[];
  onChange?: (v: string[]) => void;
  isLoading?: boolean;
}) {
  const onChange = extra?.onChange ?? vi.fn();
  render(
    <AddUsersSelect
      entityUsers={users}
      value={extra?.value ?? []}
      onChange={onChange}
      isLoading={extra?.isLoading ?? false}
    />,
  );
  const trigger = screen.getAllByRole("button")[0];
  return { trigger, onChange };
}

function openDropdownAndSearch(query?: string) {
  fireEvent.click(screen.getAllByRole("button")[0]);
  if (query !== undefined) {
    const search = screen.getByPlaceholderText("Search users");
    fireEvent.change(search, { target: { value: query } });
  }
}

describe("AddUsersSelect", () => {
  describe("trigger label", () => {
    it("reads 'Add members' whatever the role holds", () => {
      const { trigger } = setup({ value: ["alice@example.com"] });
      expect(trigger).toHaveTextContent("Add members");
    });

    it("reads 'Loading users…' and is disabled when isLoading", () => {
      const { trigger } = setup({ isLoading: true });
      expect(trigger).toHaveTextContent("Loading users…");
      expect(trigger).toBeDisabled();
    });
  });

  describe("lists only users not in the role", () => {
    it("leaves members out of the list", () => {
      setup({ value: ["bob@example.com"] });
      openDropdownAndSearch();

      const content = screen.getByTestId("dropdown-content");
      expect(within(content).getByText("Alice Admin")).toBeInTheDocument();
      expect(within(content).getByText("Alex Apple")).toBeInTheDocument();
      expect(within(content).queryByText("Bob Builder")).not.toBeInTheDocument();
      expect(within(content).getByText("NOT IN THIS ROLE (2)")).toBeInTheDocument();
    });

    it("adds a user picked from the list", () => {
      const onChange = vi.fn();
      setup({ value: ["bob@example.com"], onChange });
      openDropdownAndSearch();

      fireEvent.click(screen.getByRole("button", { name: "Add Alice Admin" }));

      expect(onChange).toHaveBeenCalledWith(["bob@example.com", "alice@example.com"]);
    });

    it("adds every user the search matches with Add all", () => {
      const onChange = vi.fn();
      setup({ value: ["bob@example.com"], onChange });
      openDropdownAndSearch("al");

      fireEvent.click(screen.getByRole("button", { name: "Add all" }));

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(new Set(onChange.mock.calls[0][0] as string[])).toEqual(
        new Set(["bob@example.com", "alice@example.com", "alex@example.com"]),
      );
    });

    it("searches by email as well as name", () => {
      setup();
      openDropdownAndSearch("bob@");

      const content = screen.getByTestId("dropdown-content");
      expect(within(content).getByText("Bob Builder")).toBeInTheDocument();
      expect(within(content).queryByText("Alice Admin")).not.toBeInTheDocument();
    });
  });

  describe("empty states", () => {
    it("renders a 'No users found' status for an empty search result", () => {
      setup();
      openDropdownAndSearch("zzzzzz");

      const status = screen.getByRole("status");
      expect(within(status).getByText(/No users found/i)).toBeInTheDocument();
    });

    it("says so when every user is already a member", () => {
      setup({
        value: ["alice@example.com", "alex@example.com", "bob@example.com"],
      });
      openDropdownAndSearch();

      expect(screen.getByRole("status")).toHaveTextContent(
        "Every user in the organization is a member",
      );
      expect(screen.getByRole("button", { name: "Add all" })).toBeDisabled();
    });
  });
});
