import React from 'react'
import ReactDOM from 'react-dom/client'
import { ReminderCard } from './components/ReminderCard'
import './styles/reminder.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ReminderCard />
  </React.StrictMode>
)
