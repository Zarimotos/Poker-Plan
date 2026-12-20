import type { RoomSnapshot } from "../api/collaboration/room";

type Task = NonNullable<RoomSnapshot["currentTask"]>;

export function TaskDetails({ task }: { task: Task }) {
  const standardAttributes = [
    ["Приоритет", task.priority],
    ["Примечания", task.notes],
    ["Теги", task.tags.join(", ")],
    ["YouTrack", task.youtrackUrl],
  ].filter(([, value]) => value !== null && value !== "");
  const attributes = [
    ...standardAttributes,
    ...Object.entries(task.attributes),
  ];
  const link = /^https?:\/\//i.test(task.youtrackUrl ?? "")
    ? task.youtrackUrl
    : null;
  return (
    <div className="task-details">
      <h3>
        {task.externalId} · {task.title}
      </h3>
      {task.description && <p>{task.description}</p>}
      {attributes.length > 0 && (
        <dl className="task-details__attributes">
          {attributes.map(([name, value], index) => (
            <div key={index}>
              <dt>{name}</dt>
              <dd>
                {name === "YouTrack" && value === link && link ? (
                  <a href={link} target="_blank" rel="noreferrer">
                    {link}
                  </a>
                ) : (
                  value || "—"
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
