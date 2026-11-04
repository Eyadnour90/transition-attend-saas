import{admin,user,response}from'../_shared/runtime.ts';
import{employeeDocumentHandler}from'../_shared/employee-document-handler.ts';
Deno.serve(employeeDocumentHandler({admin,user,response}));
