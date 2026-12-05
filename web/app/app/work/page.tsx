"use client";
import { api, connect, useSession } from "@/lib/app/session";
import { Btn, Empty, Notice, PageHead, useLoad } from "@/components/app/ui";
import { TaskRow, TaskTable } from "@/components/app/TaskTable";

export default function MyWork() {
  const s = useSession();
  const { data, error } = useLoad<{ tasks: TaskRow[] }>(() => (s.address ? api("GET", "/api/tasks?view=work") : Promise.resolve({ tasks: [] })), [s.address]);
  return (
    <>
      <PageHead kicker="hunt" title="My hunts" sub="Bounties you are trying." />
      {!s.address ? <Empty>Connect your wallet to see them. <Btn kind="ghost" className="btn-sm ml-3" onClick={connect}>Connect wallet</Btn></Empty>
        : error ? <Notice kind="error">{error}</Notice>
        : !data ? <p className="mono text-[12px] text-ink3">loading…</p>
        : data.tasks.length ? <TaskTable rows={data.tasks} who="requester" /> : <Empty action={{ href: "/app/open", label: "See open bounties" }}>Nothing yet.</Empty>}
    </>
  );
}
