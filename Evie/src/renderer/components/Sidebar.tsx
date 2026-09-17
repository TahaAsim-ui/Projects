import Clock from './Clock'
import SystemStatus from './SystemStatus'
import ActivityFeed from './ActivityFeed'
import type { ActivityEntry } from '../types'

interface Props {
  activity: ActivityEntry[]
}

export default function Sidebar({ activity }: Props): JSX.Element {
  return (
    <div className="sidebar">
      <Clock />
      <SystemStatus />
      <div className="sidebar__section-label">activity</div>
      <ActivityFeed entries={activity} />
    </div>
  )
}
