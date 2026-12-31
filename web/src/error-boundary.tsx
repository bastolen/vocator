import { Component, type ReactNode } from 'react';

interface Props {
  /** What shows in its place. As a function, it gets what went wrong. */
  instead: ReactNode | ((error: unknown) => ReactNode);
  /** It tries again when this changes. */
  retryOn?: unknown;
  children: ReactNode;
}

interface State {
  failed: boolean;
  error?: unknown;
}

/** Keeps the rest of Vocator working when a part of it, or of a plugin, crashes. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, error };
  }

  override componentDidUpdate({ retryOn }: Props, before: State) {
    // What crashes right after the change did not have its chance to work yet, but would crash again.
    if (before.failed && this.state.failed && retryOn !== this.props.retryOn) {
      this.setState({ failed: false, error: undefined });
    }
  }

  override render() {
    const { instead, children } = this.props;
    if (!this.state.failed) {
      return children;
    }
    return typeof instead === 'function' ? instead(this.state.error) : instead;
  }
}
