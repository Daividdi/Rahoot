"use client"

import { QuizzWithId } from "@rahoot/common/types/game"
import { useCallback, useEffect, useState, Component, PropsWithChildren } from "react"

import ManagerAnalytics from "@rahoot/web/components/game/create/ManagerAnalytics"
import Button from "@rahoot/web/components/Button"
import StatusPanel from "@rahoot/web/components/StatusPanel"

type Props = {
  quizzList: QuizzWithId[]
  onSelect: (_id: string, _mode?: "classic" | "team") => void
}

class ErrorBoundary extends Component<PropsWithChildren<{ fallback: string }>, { hasError: boolean }> {
  constructor(props: any) {
    super(props)
    this.state = { hasError: false }
  }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="desk-bg grid min-h-dvh w-full place-items-center p-8">
          <StatusPanel
            className="card-pop w-full max-w-lg bg-white"
            kind="error"
            headingAs="h1"
            title={`Could not load the ${this.props.fallback.toLowerCase()}`}
            description="Try opening it again."
          >
            <Button onClick={() => this.setState({ hasError: false })}>Try again</Button>
          </StatusPanel>
        </div>
      )
    }
    return this.props.children
  }
}

const ManagerDashboard = ({ quizzList, onSelect }: Props) => {
  const [localList, setLocalList] = useState<any[]>(quizzList)

  useEffect(() => { setLocalList(quizzList) }, [quizzList])

  const handleListChange = useCallback((newList: any[]) => {
    setLocalList(newList)
  }, [])

  return (
    <div className="z-10 flex w-full flex-col">
      <ErrorBoundary fallback="Dashboard">
        <ManagerAnalytics
          quizzList={localList}
          onSelect={onSelect}
          onListChange={handleListChange}
        />
      </ErrorBoundary>
    </div>
  )
}

export default ManagerDashboard
