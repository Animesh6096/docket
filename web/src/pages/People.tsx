import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileX, UserPlus, UserX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { client, ok, type Me, type Person } from "../api";
import { count, moment } from "../format";
import { Confirm, Select, tell, Tip } from "../popups";
import { Button, Empty, ErrorNote, Loading, Pager } from "../ui";

const LIMIT = 50;
const roles = { reviewer: "Reviewer", admin: "Admin" };

export function People({ me }: { me: Me }) {
  const cache = useQueryClient();
  const people = useQuery({ queryKey: ["people"], queryFn: () => ok(client.GET("/api/people")) });
  const [leaving, setLeaving] = useState<Person | null>(null); // asked whether to remove this person
  const remove = useMutation({
    mutationFn: ({ id }: Person) => ok(client.DELETE("/api/people/{person_id}", { params: { path: { person_id: id } } })),
    onSuccess: (_, { email }) => {
      tell("Account removed", email);
      return cache.invalidateQueries({ queryKey: ["people"] });
    },
  });
  useEffect(() => void (document.title = "People | Docket"), []);
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">People</h1>
      <p className="mb-4 text-muted">Reviewers upload, correct and approve. Admins also delete documents and manage people.</p>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 pb-6 lg:grid-cols-2 pane:min-h-0 pane:scroller">
        <section aria-labelledby="accounts">
          <h2 id="accounts" className="mb-3 text-xl font-semibold">
            Accounts
          </h2>
          <ErrorNote error={people.error ?? remove.error} />
          {people.isPending && <Loading rows={2} />}
          <ul aria-labelledby="accounts" className="mb-5 divide-y divide-line panel">
            {people.data?.map((person) => (
              <li key={person.id} className="flex min-h-14 items-center gap-3 px-4 py-1.5">
                <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-canary font-semibold uppercase">
                  {person.email[0]}
                </span>
                <span className="mr-auto min-w-0">
                  <span className="block truncate font-medium">{person.email}</span>
                  <span className="text-sm text-muted">
                    {roles[person.role]}
                    {person.email === me.email && ", you"}
                  </span>
                </span>
                {person.email !== me.email && (
                  <Tip text="Remove account">
                    <Button look="ghost" aria-label={`Remove ${person.email}`} className="-mr-2 text-pink-ink" onClick={() => setLeaving(person)}>
                      <UserX size={18} aria-hidden />
                    </Button>
                  </Tip>
                )}
              </li>
            ))}
          </ul>
          <NewPerson />
        </section>
        <Deletions />
      </div>
      <Confirm open={!!leaving} close={() => setLeaving(null)} title="Remove this account?" stay="Keep it" action="Remove" act={() => leaving && remove.mutate(leaving)}>
        {leaving?.email} is signed out at once and cannot sign in again. The corrections they made stay.
      </Confirm>
    </>
  );
}

function NewPerson() {
  const cache = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const [role, setRole] = useState<Person["role"]>("reviewer");
  const add = useMutation({
    mutationFn: (sent: FormData) => ok(client.POST("/api/people", { body: { email: String(sent.get("email")), password: String(sent.get("password")), role } })),
    onSuccess: ({ email }) => {
      form.current?.reset();
      setRole("reviewer");
      tell("Account added", email);
      return cache.invalidateQueries({ queryKey: ["people"] });
    },
  });
  return (
    <form
      ref={form}
      aria-label="Add a person"
      onSubmit={(event) => {
        event.preventDefault(); // an action would empty the fields even when the account is refused
        add.mutate(new FormData(event.currentTarget));
      }}
      className="space-y-4 p-4 panel"
    >
      <h2 className="text-xl font-semibold">Add a person</h2>
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <label className="block space-y-1 font-medium">
          Email
          <input name="email" type="email" required autoComplete="off" className="input font-normal" />
        </label>
        <div className="space-y-1 font-medium">
          <span aria-hidden>Role</span>
          <Select label="Role" value={role} pick={(value) => setRole(value as Person["role"])} options={roles} />
        </div>
      </div>
      <label className="block space-y-1 font-medium">
        First password
        <input name="password" required minLength={12} maxLength={200} autoComplete="off" aria-describedby="handover" className="input font-normal" />
      </label>
      <p id="handover" className="text-sm text-muted">
        At least 12 characters. Pass it on yourself: Docket sends no email.
      </p>
      <ErrorNote error={add.error} />
      <Button type="submit" look="primary" disabled={add.isPending}>
        <UserPlus size={18} aria-hidden />
        Add person
      </Button>
    </form>
  );
}

function Deletions() {
  const [offset, setOffset] = useState(0);
  const list = useQuery({
    queryKey: ["deletions", offset],
    queryFn: () => ok(client.GET("/api/deletions", { params: { query: { offset, limit: LIMIT } } })),
    placeholderData: (previous) => previous,
  });
  return (
    <section aria-labelledby="deleted">
      <h2 id="deleted" className="mb-3 text-xl font-semibold">
        Deleted documents
      </h2>
      <ErrorNote error={list.error} />
      {list.isPending && <Loading rows={3} />}
      {list.data?.total === 0 && (
        <Empty icon={FileX} title="Nothing was deleted">
          Who deleted which document will be kept here.
        </Empty>
      )}
      {!!list.data?.total && (
        <ul aria-labelledby="deleted" className="divide-y divide-line panel">
          {list.data.items.map((item) => (
            <li key={item.id} className="px-4 py-2.5">
              <p className="truncate font-medium">{item.document_name}</p>
              <p className="flex flex-wrap justify-between gap-x-4 text-sm text-muted">
                <span>
                  {item.actor}, with {count(item.invoices, "invoice")}
                </span>
                <time dateTime={item.created_at}>{moment(item.created_at)}</time>
              </p>
            </li>
          ))}
        </ul>
      )}
      <Pager total={list.data?.total ?? 0} limit={LIMIT} offset={offset} go={setOffset} />
    </section>
  );
}
