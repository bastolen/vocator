import { Component, type ReactNode } from 'react';

interface Props {
  instead: ReactNode;
  /** It tries again when this changes. */
  retryOn?: unknown;
  children: ReactNode;
}

/** Keeps the rest of Vocator working when a part of a plugin crashes. */
export class ErrorBoundary extends Component<Props> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate({ retryOn }: Props) {
    if (this.state.failed && retryOn !== this.props.retryOn) {
      this.setState({ failed: false });
    }
  }

  override render() {
    return this.state.failed ? this.props.instead : this.props.children;
  }
}
