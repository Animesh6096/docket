import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Combobox } from "@base-ui/react/combobox";
import { Menu } from "@base-ui/react/menu";
import { Select as Choice } from "@base-ui/react/select";
import { Toast } from "@base-ui/react/toast";
import { Tooltip } from "@base-ui/react/tooltip";
import { Check, ChevronsUpDown, CircleAlert, CircleCheck, Download, Search, X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { Button, button } from "./ui";

/* Everything that opens above the page. The parts and looks follow coss ui, on the same Base UI primitives. */

const option = "flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5 outline-none select-none data-highlighted:bg-desk lg:min-h-9";

export function Select({ label, value, pick, options }: { label: string; value: string; pick: (value: string) => void; options: Record<string, string> }) {
  const items = Object.entries(options).map(([value, label]) => ({ value, label }));
  return (
    <Choice.Root items={items} value={value} onValueChange={(next) => pick(next ?? "")}>
      <Choice.Trigger aria-label={label} className="input flex cursor-pointer items-center justify-between gap-2 text-left">
        <Choice.Value />
        <ChevronsUpDown size={16} className="text-muted" aria-hidden />
      </Choice.Trigger>
      <Choice.Portal>
        <Choice.Positioner sideOffset={4} alignItemWithTrigger={false} className="z-30">
          <Choice.Popup className="pop min-w-(--anchor-width) p-1">
            {items.map(({ value, label }) => (
              <Choice.Item key={value} value={value} className={option}>
                <Choice.ItemText className="grow">{label}</Choice.ItemText>
                <Choice.ItemIndicator>
                  <Check size={16} aria-hidden />
                </Choice.ItemIndicator>
              </Choice.Item>
            ))}
          </Choice.Popup>
        </Choice.Positioner>
      </Choice.Portal>
    </Choice.Root>
  );
}

type FinderProps<T> = { label: string; find: string; items: T[]; name: (item: T) => string; type: (text: string) => void; pick: (item: T) => void; row: (item: T) => ReactNode; children: ReactNode };

/** A button that opens a searchable list. The server does the searching. */
export function Finder<T extends { id: string }>({ label, find, items, name, type, pick, row, children }: FinderProps<T>) {
  return (
    <Combobox.Root items={items} filter={null} value={null as T | null} itemToStringLabel={name} onValueChange={(item) => item && pick(item)} onInputValueChange={type}>
      <Combobox.Trigger aria-label={label} className="flex w-full min-w-0 items-center gap-4 rounded-lg p-3 text-left transition-colors hover:bg-desk data-popup-open:bg-desk">
        {children}
        <ChevronsUpDown size={18} className="ml-auto shrink-0 text-muted" aria-hidden />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={6} align="start" className="z-30">
          <Combobox.Popup aria-label={find} className="pop flex max-h-[min(26rem,var(--available-height))] w-(--anchor-width) max-w-(--available-width) flex-col">
            <div className="relative border-b border-line p-2">
              <Search size={16} aria-hidden className="absolute top-1/2 left-5 -translate-y-1/2 text-muted" />
              <Combobox.Input aria-label={find} placeholder="Find by file name" className="input pl-9" />
            </div>
            <Combobox.Empty className="p-6 text-center text-muted empty:hidden">No finished document has this name.</Combobox.Empty>
            <Combobox.List className="scroller p-1 empty:hidden">
              {(item: T) => (
                <Combobox.Item key={item.id} value={item} className={option}>
                  {row(item)}
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

/** Names an icon button for people who point at it. The button keeps its own aria-label. */
export const Tip = ({ text, children }: { text: string; children: ReactElement }) => (
  <Tooltip.Root>
    <Tooltip.Trigger render={children} />
    <Tooltip.Portal>
      <Tooltip.Positioner sideOffset={6} className="z-30">
        <Tooltip.Popup className="pop border-ink bg-ink px-2 py-1 text-sm text-white">{text}</Tooltip.Popup>
      </Tooltip.Positioner>
    </Tooltip.Portal>
  </Tooltip.Root>
);

/** Downloads the invoices that match, all of them and not only the ones on the screen. */
export const Export = ({ query, disabled, className }: { query: Record<string, string>; disabled: boolean; className?: string }) => (
  <Menu.Root>
    <Menu.Trigger disabled={disabled} className={button("plain", className)}>
      <Download size={16} aria-hidden />
      Export
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner sideOffset={6} align="end" className="z-30">
        <Menu.Popup className="pop w-64 p-1">
          {Object.entries({ xlsx: ["Excel", "Invoices and their lines"], csv: ["CSV", "One row per invoice"] }).map(([format, [name, holds]]) => (
            <Menu.LinkItem key={format} href={`/api/invoices/export?${new URLSearchParams({ ...query, format })}`} download closeOnClick className={option}>
              <span>
                <span className="block font-medium">{name}</span>
                <span className="block text-sm text-muted">{holds}</span>
              </span>
            </Menu.LinkItem>
          ))}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>
);

type ConfirmProps = { open: boolean; close: () => void; title: string; stay: string; action: string; act: () => void; children: ReactNode };

export const Confirm = ({ open, close, title, stay, action, act, children }: ConfirmProps) => (
  <AlertDialog.Root open={open} onOpenChange={(next) => next || close()}>
    <AlertDialog.Portal>
      <AlertDialog.Backdrop className="fixed inset-0 z-30 bg-ink/40 backdrop-blur-xs transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <AlertDialog.Viewport className="fixed inset-0 z-30 grid grid-rows-[1fr_auto_2fr] justify-items-center p-4">
        <AlertDialog.Popup className="pop row-start-2 w-full max-w-md overflow-hidden">
          <div className="p-6">
            <AlertDialog.Title className="text-xl font-semibold">{title}</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-muted">{children}</AlertDialog.Description>
          </div>
          <div className="flex justify-end gap-2 border-t border-line bg-desk/60 px-6 py-3">
            <AlertDialog.Close render={<Button />}>{stay}</AlertDialog.Close>
            <AlertDialog.Close className={button("danger")} onClick={act}>
              {action}
            </AlertDialog.Close>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Viewport>
    </AlertDialog.Portal>
  </AlertDialog.Root>
);

const toaster = Toast.createToastManager();
/** Says what has just happened, then leaves. */
export const tell = (title: string, description?: string, type: "good" | "bad" = "good") => toaster.add({ title, description, type, priority: type === "bad" ? "high" : "low" });

function Toasts() {
  return Toast.useToastManager().toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      swipeDirection={["down", "right"]}
      className="pop flex w-full translate-x-(--toast-swipe-movement-x) translate-y-(--toast-swipe-movement-y) items-start gap-3 p-3 pl-4 duration-300 data-ending-style:translate-y-4 data-limited:hidden data-starting-style:translate-y-4"
    >
      {toast.type === "bad" ? <CircleAlert size={20} className="mt-0.5 shrink-0 text-pink-ink" aria-hidden /> : <CircleCheck size={20} className="mt-0.5 shrink-0 text-green" aria-hidden />}
      <Toast.Content className="min-w-0 grow">
        <Toast.Title className="font-medium" />
        <Toast.Description className="text-sm text-muted" />
      </Toast.Content>
      <Toast.Close aria-label="Close" className="grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-desk hover:text-ink">
        <X size={16} aria-hidden />
      </Toast.Close>
    </Toast.Root>
  ));
}

/** Clear of the bar with the approve button and of the warnings above it. */
export const Toaster = () => (
  <Toast.Provider toastManager={toaster} timeout={4000} limit={3}>
    <Toast.Portal>
      <Toast.Viewport className="fixed inset-x-4 bottom-20 z-40 mx-auto flex max-w-sm flex-col gap-2 lg:bottom-6 lg:mx-0">
        <Toasts />
      </Toast.Viewport>
    </Toast.Portal>
  </Toast.Provider>
);
