import { createRoot } from 'react-dom/client';
import '../../ui/theme.css';
import '../../organizer/organizer.css';
import { Root } from '../../organizer/App';

createRoot(document.getElementById('root')!).render(<Root />);
