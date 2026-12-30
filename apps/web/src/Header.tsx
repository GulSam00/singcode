'use client';

import { MessageCircleQuestion, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';

import Sidebar from './Sidebar';

type ExpandedButton = 'theme' | 'contact' | null;

interface ExpandableButtonProps {
  buttonKey: ExpandedButton;
  expanded: ExpandedButton;
  label: string;
  icon: ReactNode;
  onClick: () => void;
}

function ExpandableButton({ buttonKey, expanded, label, icon, onClick }: ExpandableButtonProps) {
  const isExpanded = expanded === buttonKey;

  return (
    <Button
      variant="outline"
      size={isExpanded ? 'default' : 'icon'}
      className="dark:hover:bg-primary dark:hover:text-primary-foreground transition-all"
      onClick={onClick}
    >
      {icon}
      {isExpanded && label}
    </Button>
  );
}

export default function Header() {
  const [expanded, setExpanded] = useState<ExpandedButton>(null);
  const { theme, setTheme } = useTheme();
  const headerRef = useRef<HTMLDivElement>(null);

  const router = useRouter();

  const handleClickContact = () => {
    const contactUrl = 'https://walla.my/survey/K79c5bC6alDqc1qiaaES';
    window.open(contactUrl, '_blank');
  };

  const handleExpandableClick = (key: ExpandedButton, action: () => void) => {
    if (expanded === key) {
      action();
      setExpanded(null);
    } else {
      setExpanded(key);
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setExpanded(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="bg-background sticky top-0 z-50 flex h-16 w-full max-w-md shrink-0 items-center justify-between border-b p-4">
      <div
        className="font-barcode hover:text-accent cursor-pointer text-5xl transition-colors"
        onClick={() => router.push('/')}
      >
        SINGCODE
      </div>
      <div ref={headerRef} className="flex items-center gap-2">
        <ExpandableButton
          buttonKey="theme"
          expanded={expanded}
          label={theme === 'dark' ? '라이트' : '다크'}
          icon={
            <span className="relative h-4 w-4">
              <Sun className="absolute h-4 w-4 scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90" />
              <Moon className="absolute h-4 w-4 scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0" />
            </span>
          }
          onClick={() =>
            handleExpandableClick('theme', () => setTheme(theme === 'dark' ? 'light' : 'dark'))
          }
        />

        <ExpandableButton
          buttonKey="contact"
          expanded={expanded}
          label="문의"
          icon={<MessageCircleQuestion className="h-4 w-4" />}
          onClick={() => handleExpandableClick('contact', handleClickContact)}
        />

        <Sidebar />
      </div>
    </header>
  );
}
