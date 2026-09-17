import { AnimatePresence, motion } from 'framer-motion'
import { formatActivity } from '../utils'
import type { ActivityEntry } from '../types'

interface Props {
  entries: ActivityEntry[]
}

export default function ActivityFeed({ entries }: Props): JSX.Element {
  return (
    <div className="activity-feed">
      <AnimatePresence initial={false}>
        {entries.map((entry) => (
          <motion.div
            key={entry.id}
            className={`activity-item activity-item--${entry.status}`}
            initial={{ opacity: 0, x: 8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <span className="activity-item__dot" />
            {formatActivity(entry.toolName, entry.input)}
          </motion.div>
        ))}
      </AnimatePresence>
      {entries.length === 0 && <div className="activity-feed__empty">no activity yet</div>}
    </div>
  )
}
