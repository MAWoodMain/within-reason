"""Human approval of individual Last Toll balance reviews. Runs offline."""

from concurrent.futures import ThreadPoolExecutor
import json
import tkinter as tk
from tkinter import filedialog, messagebox

import review_store as store


INK, PANEL, FIELD = "#101620", "#1c2532", "#0b1018"
GOLD, MINT, WHITE, MUTED, RED = "#ffca61", "#7ce2d0", "#f6f4ec", "#b9c7d7", "#ff9898"
LIMIT = 2000


def label(parent, text, color=WHITE, size=11, bold=False, **options):
    return tk.Label(parent, text=text, anchor="w", justify="left",
                    fg=color, bg=parent["bg"], font=("Liberation Sans", size, "bold" if bold else "normal"),
                    **options)


def button(parent, text, action, primary=False):
    return tk.Button(parent, text=text, command=action, bg=GOLD if primary else "#304056",
                     fg=INK if primary else WHITE, activebackground=MINT, activeforeground=INK,
                     font=("Liberation Sans", 11, "bold"), relief="flat", borderwidth=0,
                     padx=14, pady=9, cursor="hand2", highlightbackground=parent["bg"],
                     highlightcolor=MINT, highlightthickness=2)


def textbox(parent, row, value=None, code=False):
    frame = tk.Frame(parent, bg=FIELD)
    frame.grid(row=row, column=0, sticky="nsew", padx=14, pady=(0, 12))
    scroll = tk.Scrollbar(frame)
    scroll.pack(side="right", fill="y")
    box = tk.Text(frame, wrap="word", width=1, height=1, bg=FIELD, fg=WHITE, relief="flat",
                  padx=10, pady=8, insertbackground=WHITE, selectbackground="#355760",
                  font=("DejaVu Sans Mono", 10) if code else ("Liberation Sans", 11),
                  exportselection=False, highlightthickness=1, highlightbackground="#354253",
                  highlightcolor=MINT, yscrollcommand=scroll.set)
    box.pack(fill="both", expand=True)
    scroll.configure(command=box.yview)
    if value is not None:
        box.insert("1.0", value)
        box.configure(state="disabled")
    return box


def duration(seconds):
    return "—" if seconds is None else f"{seconds // 60}:{seconds % 60:02}"


def summary(review):
    def number(key):
        return "—" if review.get(key) is None else str(review[key])

    replay = review.get("replay")
    stages = "  /  ".join(map(duration, review.get("stageSeconds") or []))
    return [
        ("CREW", number("crewSize")),
        ("DURATION", duration(review.get("durationSeconds"))),
        ("STAGES DONE", number("completedStages")),
        ("STAGE TIMES", stages or "—"),
        ("BUILT / LOST", f"{number('crewBuilt')} / {number('crewLost')}"),
        ("REPORTS / SURVEYS", f"{len(review['reports'])} / {len(review['interviews'])}"),
        ("REPLAY ORDERS", f"{len(replay['orders']):,}" if replay else "Unavailable"),
    ]


class CampaignReview(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Within Reason Campaign Review")
        self.geometry(f"{min(1120, self.winfo_screenwidth()-40)}x{min(780, self.winfo_screenheight()-80)}")
        self.minsize(880, 610)
        self.configure(bg=INK)
        tk.Frame(self, height=3, bg=GOLD).pack(fill="x")
        header = tk.Frame(self, bg=INK)
        header.pack(fill="x", padx=22, pady=(12, 0))
        label(header, "WITHIN REASON", GOLD, 14, True).pack(side="left")
        label(header, " /  Campaign Review", WHITE, 14, True).pack(side="left")
        label(header, "LOCAL ONLY", MINT, 10, True).pack(side="right")
        self.page = tk.Frame(self, bg=INK)
        self.page.pack(fill="both", expand=True, padx=22, pady=18)
        self.home()

    def report_callback_exception(self, *_):
        # Never send an archive filename, private feedback or backend errors to stderr.
        messagebox.showerror("Campaign Review", "Could not complete this action. Try again.", parent=self)

    def clear(self):
        for child in self.page.winfo_children():
            child.destroy()

    def home(self, approved=None):
        self.clear()
        card = tk.Frame(self.page, bg=PANEL, padx=30, pady=25)
        card.pack(expand=True)
        if approved:
            label(card, "REVIEW READY   /   24 HOURS", MINT, 11, True).pack(anchor="w")
            label(card, "Ask a Within Reason chat to review this run.", WHITE, 19, True).pack(pady=10)
            row = tk.Frame(card, bg=PANEL)
            row.pack(anchor="w")
            label(row, approved, GOLD, 17, True).pack(side="left", padx=(0, 12))
            button(row, "Copy reference", lambda: self.copy(row, approved)).pack(side="left")
        else:
            label(card, "THE ORDER OF THE LAST TOLL    /    1 OF 2", GOLD, 11, True).pack(anchor="w")
            label(card, "Review one mission", WHITE, 25, True).pack(anchor="w", pady=10)
            label(card, "In Admin, open a finished mission in the Match Archive.\n"
                        "Choose Download .zip Bundle, then open that ZIP here.", WHITE, 13).pack(anchor="w")
        label(card, "This tool uploads nothing. The original replay, logs and player comments stay private.\n"
                    "You decide which feedback to include with the gameplay data.", MUTED).pack(anchor="w", pady=18)
        row = tk.Frame(card, bg=PANEL)
        row.pack(anchor="w")
        button(row, "Choose bundle", self.choose, primary=True).pack(side="left", padx=(0, 10))
        button(row, "Approved reviews", self.manage).pack(side="left")

    def copy(self, row, reference):
        self.clipboard_clear()
        self.clipboard_append(reference)
        row.winfo_children()[-1].configure(text="Copied")

    def choose(self):
        path = filedialog.askopenfilename(parent=self, title="Choose a Last Toll match bundle",
                                          filetypes=[("Match bundle", "*.zip")])
        if not path:
            return
        self.clear()
        label(self.page, "Preparing the local preview…", MINT, 16, True).pack(expand=True)
        pool = ThreadPoolExecutor(max_workers=1)
        task = pool.submit(store.load_bundle, path)
        pool.shutdown(wait=False)

        def ready():
            if not task.done():
                self.after(80, ready)
                return
            try:
                data = task.result()
                self.preview(data["review"], data["privateNotes"])
            except Exception:
                self.home()
                messagebox.showerror("Unable to read this bundle",
                                     "Choose a complete ZIP for a finished Last Toll mission. "
                                     "Check that it is readable and within the supported size limits.", parent=self)
        ready()

    def preview(self, review, private_notes):
        self.clear()
        title = tk.Frame(self.page, bg=INK)
        title.pack(fill="x")
        label(title, f"Mission {review['mission']:02}    /    {review['result'].capitalize()}",
              WHITE, 19, True).pack(side="left")
        label(title, "2 OF 2    /    REVIEW BEFORE SHARING", GOLD, 10, True).pack(side="right")
        strip = tk.Frame(self.page, bg=PANEL, pady=9)
        strip.pack(fill="x", pady=12)
        for key, value in summary(review):
            cell = tk.Frame(strip, bg=PANEL)
            cell.pack(side="left", expand=True)
            label(cell, key, MUTED, 9, True).pack(anchor="w")
            label(cell, value, WHITE, 12, True).pack(anchor="w")

        footer = tk.Frame(self.page, bg=INK)
        footer.pack(side="bottom", fill="x", pady=(12, 0))
        button(footer, "Discard", self.home).pack(side="left")
        label(footer, "Within Reason chats on this PC can read the data and your note for 24 hours.\n"
                      "Tactics may identify players. Remove personal details before approving.", MUTED, 10
              ).pack(side="left", padx=12)
        panels = tk.Frame(self.page, bg=INK)
        panels.pack(fill="both", expand=True)
        panels.columnconfigure((0, 1), weight=1, uniform="halves")
        panels.rowconfigure(0, weight=1)
        left = tk.Frame(panels, bg=PANEL)
        right = tk.Frame(panels, bg=PANEL)
        left.grid(row=0, column=0, sticky="nsew", padx=(0, 6))
        right.grid(row=0, column=1, sticky="nsew", padx=(6, 0))
        for panel in (left, right):
            panel.columnconfigure(0, weight=1)
            panel.rowconfigure(1, weight=1)
        right.rowconfigure(4, weight=1)
        label(left, "INCLUDED    /    Gameplay and survey data", MINT, 11, True).grid(
            row=0, sticky="w", padx=14, pady=12)
        textbox(left, 1, json.dumps(review, indent=2, ensure_ascii=False), code=True)
        label(right, "PRIVATE    /    Original player feedback", GOLD, 11, True).grid(
            row=0, sticky="w", padx=14, pady=12)
        textbox(right, 1, "\n\n".join(private_notes) or "No comments available.")
        label(right, "INCLUDED    /    Your feedback summary", MINT, 11, True).grid(
            row=2, sticky="w", padx=14, pady=(0, 3))
        counter = label(right, "", MUTED, 10)
        counter.grid(row=3, sticky="w", padx=14, pady=(0, 6))
        note = textbox(right, 4)

        def approve():
            text = note.get("1.0", "end-1c")
            if len(text) > LIMIT:
                return
            try:
                reference = store.publish(review, text.strip())
            except Exception:
                messagebox.showerror("Approval failed", "Check the note and local review storage, then retry.", parent=self)
                return
            self.home(reference)

        submit = button(footer, "Approve for 24 hours", approve, primary=True)
        submit.pack(side="right")

        def count(*_):
            length = len(note.get("1.0", "end-1c"))
            counter.configure(text=f"Optional   ·   {length:,} / {LIMIT:,} characters",
                              fg=RED if length > LIMIT else MUTED)
            submit.configure(state="disabled" if length > LIMIT else "normal")
            note.edit_modified(False)

        note.bind("<<Modified>>", count)
        count()

    def manage(self):
        rows = store.list_reviews()
        self.clear()
        label(self.page, "Approved reviews", WHITE, 19, True).pack(anchor="w")
        label(self.page, "Revoking a review blocks future reads. It cannot erase copies already in chats.",
              MUTED).pack(anchor="w", pady=10)
        actions = tk.Frame(self.page, bg=INK)
        actions.pack(side="bottom", fill="x", pady=(12, 0))
        button(actions, "Back", self.home).pack(side="left")
        if not rows:
            label(self.page, "No active reviews", MINT, 14).pack(expand=True)
            return
        scroll = tk.Scrollbar(self.page)
        scroll.pack(side="right", fill="y")
        items = tk.Listbox(self.page, bg=PANEL, fg=WHITE, selectbackground="#345064", selectforeground=WHITE,
                           font=("DejaVu Sans Mono", 12), activestyle="none", borderwidth=0,
                           exportselection=False, yscrollcommand=scroll.set)
        scroll.configure(command=items.yview)
        items.pack(fill="both", expand=True)
        for row in rows:
            items.insert("end", f"  Mission {row['mission']:02}      {row['ref']}")
        items.selection_set(0)

        def revoke():
            if items.curselection():
                row = rows[items.curselection()[0]]
                if messagebox.askyesno("Revoke review", f"Revoke access to review {row['ref']}?", parent=self):
                    store.revoke(row["ref"])
                    self.manage()

        button(actions, "Revoke", revoke).pack(side="right")


def main():
    CampaignReview().mainloop()


if __name__ == "__main__":
    main()
