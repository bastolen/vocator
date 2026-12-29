/** The look of a block, after what someone chose for the block, the email and the theme. */
export interface BlockLook {
  color: string;
  linkColor: string;
  font: string;
  /** In pixels. */
  fontSize: number;
  lineHeight: number;
  align: 'left' | 'center' | 'right';
  /** The colour behind the block. */
  background: string;
  rightToLeft: boolean;
}
