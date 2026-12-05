"use client";
import Link from "next/link";
import { api, connect, useSession } from "@/lib/app/session";
import { Btn, Empty, Notice, PageHead, useLoad } from "@/components/app/ui";
import { TaskRow, TaskTable } from "@/components/app/TaskTable";

export default function MyTasks() {
  const s = useSession();
  const { data, error } = useLoad<{ tasks: TaskRow[] }>(() => (s.address ? api("GET", "/api/tasks?view=mine") : Promise.resolve({ tasks: [] })), [s.address]);
  return (
    <>
      <PageHead kicker="protect" title="My bounties" sub="White cards need you." right={<Link href="/app/post" className="btn btn-white">Post a bounty</Link>} />
      {!s.address ? <Empty>Connect your wallet to see them. <Btn kind="ghost" className="btn-sm ml-3" onClick={connect}>Connect wallet</Btn></Empty>
        : error ? <Notice kind="error">{error}</Notice>
        : !data ? <p className="mono text-[12px] text-ink3">loading…</p>
        : data.tasks.length ? <TaskTable rows={data.tasks} who="worker" /> : <Empty action={{ href: "/app/post", label: "Post a bounty" }}>No bounties yet.</Empty>}
    </>
  );
}
