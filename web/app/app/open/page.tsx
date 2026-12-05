"use client";
import { api } from "@/lib/app/session";
import { Empty, Notice, PageHead, useLoad } from "@/components/app/ui";
import { TaskRow, TaskTable } from "@/components/app/TaskTable";

export default function OpenWork() {
  const { data, error, reload } = useLoad<{ tasks: TaskRow[] }>(() => api("GET", "/api/tasks?view=open"));
  return (
    <>
      <PageHead kicker="hunt" title="Open bounties" sub="Pick one and ask to try."
        right={<button onClick={reload} className="chip-btn">Refresh ↻</button>} />
      {error ? <Notice kind="error">{error}</Notice> : !data ? <p className="mono text-[12px] text-ink3">loading…</p>
        : data.tasks.length ? <TaskTable rows={data.tasks} who="requester" /> : <Empty>None open right now. New ones show up here.</Empty>}
    </>
  );
}
