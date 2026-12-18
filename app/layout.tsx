import {Runtime} from '../components/account-health';
import type {Metadata} from 'next';
import './globals.css';
import './legal-nav.css';
import './readability.css';
import './owner.css';
import './company.css';
import './actions.css';
import './branding.css';
import './payment.css';
import './employee-files.css';
import './schedules.css';
import './permissions.css';
import './reports.css';
import {AppDeviceProvider} from '../components/app-actions';
export const metadata:Metadata={title:'Hodoory | حضوري',description:'Attendance, payroll and people — built around your company.',manifest:'/hodoory-install-v2.webmanifest',icons:{icon:[{url:'/favicon.ico?v=hodoory-brand-1',sizes:'any'},{url:'/favicon.png?v=hodoory-brand-1',type:'image/png',sizes:'48x48'}],apple:'/brand/hodoory-install-apple-v2.png'},appleWebApp:{capable:true,statusBarStyle:'default',title:'حضوري'}};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="ar" dir="rtl"><body><Runtime/><AppDeviceProvider>{children}</AppDeviceProvider></body></html>}



