import Link from 'next/link';
import { FileQuestion, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function NotFound() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <Card className="max-w-md w-full text-center shadow-lg">
        <CardHeader>
          <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center mx-auto mb-2 text-muted-foreground">
            <FileQuestion className="h-6 w-6" />
          </div>
          <CardTitle className="text-xl">Resource Not Found</CardTitle>
          <CardDescription className="text-xs">
            The requested monitoring view, dashboard route, or asset does not exist.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild className="w-full gap-2">
            <Link href="/">
              <Home className="h-4 w-4" />
              <span>Return to Overview</span>
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
