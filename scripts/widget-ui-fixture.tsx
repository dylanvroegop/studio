import React from 'react';
import {createRoot} from 'react-dom/client';
import WidgetSettings from '../src/components/WidgetSettings';
createRoot(document.getElementById('root')!).render(<WidgetSettings user={{getIdToken:async()=> 'fixture'}}/>);