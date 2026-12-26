import { Pencil, Lock, Check } from 'lucide-react';

interface EditGuardBarProps {
  isEditing: boolean;
  onToggleEdit: (editing: boolean) => void;
  locked?: boolean;
  lockedReason?: string;
  label?: string;
}

export function EditGuardBar({
  isEditing,
  onToggleEdit,
  locked = false,
  lockedReason = 'This record is locked and can no longer be edited.',
  label = 'Unlock Editing',
}: EditGuardBarProps) {
  if (locked) {
    return (
      <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#271556] border border-[#3D277A] text-xs font-medium text-[#B6ADD4]">
        <Lock className="w-3.5 h-3.5 text-[#F5B71A]" />
        <span>{lockedReason}</span>
      </div>
    );
  }

  return isEditing ? (
    <button
      type="button"
      onClick={() => onToggleEdit(false)}
      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#2DD487] text-[#0A291C] text-xs font-bold hover:bg-[#4ADE80] transition-colors whitespace-nowrap"
    >
      <Check className="w-3.5 h-3.5" />
      Done Editing
    </button>
  ) : (
    <button
      type="button"
      onClick={() => onToggleEdit(true)}
      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1D1040] border border-[#F5B71A]/60 text-[#F5B71A] text-xs font-bold hover:bg-[#F5B71A] hover:text-[#1D0B44] transition-colors whitespace-nowrap"
    >
      <Pencil className="w-3.5 h-3.5" />
      {label}
    </button>
  );
}
