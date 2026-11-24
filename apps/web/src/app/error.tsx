'use client';

import * as React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    console.error('Unhandled UI Error:', error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <Card className="max-w-md w-full border-destructive/30 shadow-lg">
        <CardHeader className="text-center">
          <div className="h-12 w-12 rounded-full bg-destructive/15 text-destructive flex items-center justify-center mx-auto mb-2">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <CardTitle className="text-lg">Dashboard Error Encountered</CardTitle>
          <CardDescription className="text-xs">
            An unexpected error occurred while rendering the interface.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="p-3 rounded bg-muted/60 text-xs font-mono text-muted-foreground break-all">
            {error.message || 'Unknown application error'}
          </div>
          <Button onClick={() => reset()} className="w-full gap-2" variant="outline">
            <RotateCcw className="h-4 w-4" />
            <span>Try Again</span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
